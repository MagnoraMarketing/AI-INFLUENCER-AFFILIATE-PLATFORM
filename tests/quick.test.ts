import { describe, it, expect, beforeAll, vi } from "vitest";
import { freshDb } from "./helpers";
import { one } from "@/lib/db";
import { productUrlFrom } from "@/lib/shops/catalog";
import { createSalesVideo } from "@/lib/pipeline/quick";

const SHOPIFY = {
  product: {
    id: 777, title: "Cam Cam Puslepude", handle: "cam-cam-puslepude", body_html: "<p>Blød puslepude i økologisk bomuld.</p>",
    vendor: "Cam Cam", product_type: "Puslepuder", images: [{ src: "https://cdn.shopify.com/p.jpg" }],
    variants: [{ price: "499.00", compare_at_price: "599.00", available: true, barcode: "5712" }],
  },
};

const BABYSAM_HTML = `<html><script type="application/ld+json">{"@type":"Product","name":"Klapvogn X","sku":"BS1","offers":{"price":"1999","availability":"InStock"},"image":"https://img/bs.jpg"}</script></html>`;

describe("Lav salgsvideo fra kampagne + produktlink", () => {
  let lux = 0;
  beforeAll(async () => {
    await freshDb();
    delete process.env.HF_TOKEN;
    lux = Number((await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='10904'"))!.id);
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url) === "https://luxbaby.dk/products/cam-cam-puslepude.json") return Response.json(SHOPIFY);
      if (String(url) === "https://www.babysam.dk/klapvogn-x") return new Response(BABYSAM_HTML, { status: 200 });
      throw new Error(`Uventet netværkskald: ${url}`);
    });
  });

  it("forstår butikslinks og Partner-Ads-links med htmlurl", () => {
    expect(productUrlFrom("luxbaby.dk/products/x?variant=1#top")).toBe("https://luxbaby.dk/products/x?variant=1");
    expect(productUrlFrom("https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl=https%3A%2F%2Fluxbaby.dk%2Fproducts%2Fx")).toBe("https://luxbaby.dk/products/x");
    expect(productUrlFrom("http://localhost/x")).toBeNull();
  });

  it("henter produktet, laver projekt med sporbart Partner-Ads-link", async () => {
    const r = await createSalesVideo(lux, "https://luxbaby.dk/products/cam-cam-puslepude");
    expect(r.productName).toBe("Cam Cam Puslepude");
    const l = await one<any>("SELECT l.target_url FROM video_projects vp JOIN affiliate_links l ON l.id=vp.affiliate_link_id WHERE vp.id=$1", [r.projectId]);
    expect(l.target_url).toContain("partnerid=52168&bannerid=106900");
    expect(l.target_url).toContain(encodeURIComponent("https://luxbaby.dk/products/cam-cam-puslepude"));
    expect(l.target_url).toContain(`uid=v${r.projectId}`);
  });

  it("afviser link fra en anden butik end kampagnen", async () => {
    await expect(createSalesVideo(lux, "https://www.babysam.dk/produkt/x")).rejects.toThrow(/babysam\.dk/);
  });

  it("uden link vælges kampagnens bedste produkt", async () => {
    const r = await createSalesVideo(lux, "");
    expect(r.productName).toBe("Cam Cam Puslepude");
  });

  it("BabySam: kræver affiliate-link første gang, gemmer det og bygger video om produktet i linket", async () => {
    const bs = Number((await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='7013'"))!.id);
    await expect(createSalesVideo(bs, "")).rejects.toThrow(/Første gang/);
    const paLink = "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=55555&htmlurl=https://www.babysam.dk/klapvogn-x";
    const r = await createSalesVideo(bs, paLink);
    expect(r.productName).toBe("Klapvogn X");
    const prog = await one<any>("SELECT deeplink_template FROM affiliate_programs WHERE id=$1", [bs]);
    expect(prog.deeplink_template).toContain("bannerid=55555");
    // Næste gang er et almindeligt produktlink nok
    const r2 = await createSalesVideo(bs, "https://www.babysam.dk/klapvogn-x");
    const l = await one<any>("SELECT l.target_url FROM video_projects vp JOIN affiliate_links l ON l.id=vp.affiliate_link_id WHERE vp.id=$1", [r2.projectId]);
    expect(l.target_url).toContain("bannerid=55555");
    expect(l.target_url).toContain(`uid=v${r2.projectId}`);
  });
});

describe("Eget affiliate-link på produktet bruges i videoen", () => {
  it("manual_affiliate_url går forud for kampagnens skabelon", async () => {
    const { createProjectForProduct } = await import("@/lib/pipeline/content");
    const { query } = await import("@/lib/db");
    const p = await one<any>("SELECT id FROM products WHERE name='Cam Cam Puslepude'");
    await query("UPDATE products SET manual_affiliate_url=$2 WHERE id=$1", [p.id, "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=999&htmlurl=https://luxbaby.dk/products/cam-cam-puslepude"]);
    const id = await createProjectForProduct(Number(p.id));
    const l = await one<any>("SELECT l.target_url FROM video_projects vp JOIN affiliate_links l ON l.id=vp.affiliate_link_id WHERE vp.id=$1", [id]);
    expect(l.target_url).toContain("bannerid=999");
    expect(l.target_url).toContain(`uid=v${id}`);
  });
});
