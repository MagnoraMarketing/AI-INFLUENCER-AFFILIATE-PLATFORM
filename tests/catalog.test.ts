import { describe, it, expect, beforeAll, vi } from "vitest";
import { freshDb } from "./helpers";
import { query, one } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { importProducts } from "@/lib/pipeline/partnerads";
import { rankAllProducts } from "@/lib/pipeline/products";
import { mapShopifyProduct, parseProductJsonLd, parseSitemapLocs } from "@/lib/shops/catalog";

const shopifyProduct = (id: number, title: string, price: string, available = true, compare: string | null = null) => ({
  id, title, handle: `p-${id}`, vendor: "Liewood", product_type: "Sengetøj", body_html: "<p>Blødt <b>økologisk</b> bomuld.</p>",
  images: [{ src: `https://cdn.shopify.com/${id}.jpg` }],
  variants: [{ price, compare_at_price: compare, available, barcode: "5700000000001" }],
});
const POPULAR = { products: [shopifyProduct(1, "Sengetøj junior", "299.00", true, "399.00"), shopifyProduct(2, "Udsolgt bamse", "99.00", false), shopifyProduct(3, "Savlesmæk 3-pak", "88.76", true, "119.95")] };

const PRODUCT_PAGE = (name: string, sku: string, price: string, avail: string) => `<html><head>
<script type="application/ld+json">{"@type":"Organization","name":"BabySam"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"${name}","sku":"${sku}","brand":{"@type":"Brand","name":"Joha"},
"image":["https://cdn.babysam.dk/${sku}.jpg"],"description":"Varm uld &amp; blød","offers":{"@type":"Offer","price":"${price}","priceCurrency":"DKK","availability":"http://schema.org/${avail}"}}</script>
</head></html>`;

describe("Automatisk produktkilde fra butikkens katalog", () => {
  const calls: string[] = [];
  beforeAll(async () => {
    await freshDb();
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      calls.push(u);
      const ok = (body: string) => new Response(body, { status: 200 });
      if (u.startsWith("https://luxbaby.dk/collections/populaere-produkter/products.json")) return ok(JSON.stringify(u.includes("page=1") ? POPULAR : { products: [] }));
      if (u === "https://www.babysam.dk/robots.txt") return ok("User-agent: *\nSitemap: https://www.babysam.dk/sitemap-index.xml\n");
      if (u === "https://www.babysam.dk/sitemap-index.xml") return ok(`<sitemapindex><sitemap><loc>https://www.babysam.dk/sitemap-1-productgroups.xml</loc></sitemap><sitemap><loc>https://www.babysam.dk/sitemap-1-products.xml</loc></sitemap></sitemapindex>`);
      if (u === "https://www.babysam.dk/sitemap-1-products.xml") return ok(`<urlset><url><loc>https://www.babysam.dk/joha-cardigan</loc></url><url><loc>https://www.babysam.dk/joha-hue</loc></url></urlset>`);
      if (u === "https://www.babysam.dk/joha-cardigan") return ok(PRODUCT_PAGE("Joha Uld Cardigan", "J1", "329.95", "InStock"));
      if (u === "https://www.babysam.dk/joha-hue") return ok(PRODUCT_PAGE("Joha Hue", "J2", "149.95", "OutOfStock"));
      throw new Error(`Uventet netværkskald: ${u}`);
    });
  });

  it("migreringen opsætter Luxbaby (Shopify + affiliate-link) og partner-ID 52168", async () => {
    const lux = await one<any>("SELECT * FROM affiliate_programs WHERE external_program_id='10904'");
    expect(lux).toMatchObject({ catalog_type: "shopify", catalog_url: "https://luxbaby.dk", trending_collection: "populaere-produkter" });
    expect(lux.deeplink_template).toBe("https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl={url}");
    expect(await getSetting("partnerads_partner_id")).toBe("52168");
  });

  it("mapper Shopify-produkter (laveste tilgængelige pris, førpris, lager)", () => {
    const p = mapShopifyProduct(POPULAR.products[0], "https://luxbaby.dk", "Luxbaby.dk", 1)!;
    expect(p).toMatchObject({ external_id: "shopify-1", price: 299, old_price: 399, in_stock: true, brand: "Liewood", category: "Sengetøj", trend_rank: 1, product_url: "https://luxbaby.dk/products/p-1" });
    expect(p.description).toBe("Blødt økologisk bomuld.");
    expect(mapShopifyProduct(POPULAR.products[1], "https://luxbaby.dk", "Luxbaby.dk", 2)!.in_stock).toBe(false);
  });

  it("læser schema.org Product fra en produktside og sitemap", () => {
    const p = parseProductJsonLd(PRODUCT_PAGE("Joha Uld Cardigan", "J1", "329.95", "InStock"), "https://www.babysam.dk/joha-cardigan", "Babysam.dk")!;
    expect(p).toMatchObject({ external_id: "site-J1", name: "Joha Uld Cardigan", price: 329.95, in_stock: true, brand: "Joha", image_url: "https://cdn.babysam.dk/J1.jpg" });
    expect(parseSitemapLocs("<url><loc> https://a.dk/x?a=1&amp;b=2 </loc></url>")).toEqual(["https://a.dk/x?a=1&b=2"]);
  });

  it("importerer Luxbabys populære produkter med trend-placering", async () => {
    const lux = await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='10904'");
    expect(await importProducts(lux.id)).toEqual({ imported: 3 });
    const rows = await query<any>("SELECT external_id, trend_rank, source FROM products WHERE program_id=$1 ORDER BY trend_rank", [lux.id]);
    expect(rows.map((r) => [r.external_id, r.trend_rank, r.source])).toEqual([["shopify-1", 1, "shopify"], ["shopify-2", 2, "shopify"], ["shopify-3", 3, "shopify"]]);
    expect((await one<any>("SELECT last_import_status FROM affiliate_programs WHERE id=$1", [lux.id])).last_import_status).toMatch(/^OK \(butik/);
  });

  it("importerer et udsnit af BabySam via sitemap og flytter cursoren", async () => {
    const bs = await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='7013'");
    expect(await importProducts(bs.id)).toEqual({ imported: 2 });
    expect(calls).not.toContain("https://www.babysam.dk/sitemap-1-productgroups.xml");
    const hue = await one<any>("SELECT in_stock, source FROM products WHERE external_id='site-J2'");
    expect(hue).toMatchObject({ in_stock: false, source: "sitemap" });
  });

  it("rangerer trendende produkter højest og springer produkter uden affiliate-link over", async () => {
    await rankAllProducts();
    const lux = await query<any>("SELECT external_id, score::float s, score_breakdown b FROM products WHERE merchant='Luxbaby.dk' ORDER BY score DESC");
    expect(lux[0].external_id).toBe("shopify-1");
    expect(lux[0].b.trend.value).toContain("#1");
    expect(lux.find((r) => r.external_id === "shopify-2").s).toBe(0); // udsolgt
    // BabySam har endnu intet affiliate-link (bannerid) → ingen video uden indtjening
    const bs = await one<any>("SELECT score::float s, score_breakdown b FROM products WHERE external_id='site-J1'");
    expect(bs.s).toBe(0);
    expect(bs.b.excluded.value).toMatch(/Mangler affiliate-link/);
  });
});
