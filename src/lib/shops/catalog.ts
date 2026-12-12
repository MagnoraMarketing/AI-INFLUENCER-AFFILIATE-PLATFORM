// Henter produkter direkte fra butikkens offentlige katalog, så platformen kører automatisk
// uden et Partner-Ads-feed. Kun offentlige, crawlbare sider (robots.txt) bruges.
import type { FeedProduct } from "../partnerads/feed";

export interface CatalogProduct extends FeedProduct {
  trend_rank: number | null;
}

const UA = "Mozilla/5.0 (compatible; AffiliateCatalog/1.0)";

async function get(url: string, timeoutMs = 20_000): Promise<Response> {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new Error("Kun https-URL'er er tilladt");
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${u.hostname} HTTP ${res.status}`);
  return res;
}

export function stripHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  const t = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return t ? t.slice(0, 5000) : null;
}

function baseOf(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.host}`;
}

// ---------- Shopify ----------

export function mapShopifyProduct(p: any, base: string, merchant: string, rank: number | null): CatalogProduct | null {
  if (!p?.id || !p?.title || !p?.handle) return null;
  const variants: any[] = Array.isArray(p.variants) ? p.variants : [];
  const available = variants.filter((v) => v.available !== false);
  const pick = (available.length ? available : variants).reduce<any>(
    (best, v) => (best === null || Number(v.price) < Number(best.price) ? v : best),
    null,
  );
  const price = pick ? Number(pick.price) : NaN;
  const compare = pick?.compare_at_price ? Number(pick.compare_at_price) : NaN;
  return {
    external_id: `shopify-${p.id}`,
    merchant,
    name: String(p.title).slice(0, 500),
    description: stripHtml(p.body_html),
    price: isFinite(price) ? price : null,
    old_price: isFinite(compare) && compare > price ? compare : null,
    image_url: p.images?.[0]?.src ?? null,
    category: p.product_type || null,
    brand: p.vendor || null,
    ean: pick?.barcode || null,
    in_stock: variants.length ? available.length > 0 : null,
    stock_quantity: null,
    affiliate_url: null,
    product_url: `${base}/products/${p.handle}`,
    raw: null as any,
    trend_rank: rank,
  };
}

/** Henter butikkens "populære produkter" i den rækkefølge butikken selv viser dem (= trend_rank). */
export async function fetchShopify(catalogUrl: string, merchant: string, trendingCollection: string | null, maxProducts = 250): Promise<CatalogProduct[]> {
  const base = baseOf(catalogUrl);
  const path = trendingCollection ? `/collections/${encodeURIComponent(trendingCollection)}/products.json` : "/products.json";
  const out: CatalogProduct[] = [];
  for (let page = 1; out.length < maxProducts && page <= 4; page++) {
    const res = await get(`${base}${path}?limit=250&page=${page}`);
    const data = (await res.json()) as { products?: any[] };
    const list = data.products ?? [];
    if (!list.length) break;
    for (const p of list) {
      const m = mapShopifyProduct(p, base, merchant, trendingCollection ? out.length + 1 : null);
      if (m) out.push(m);
      if (out.length >= maxProducts) break;
    }
    if (list.length < 250) break;
  }
  return out;
}

// ---------- Sitemap + JSON-LD ----------

export function parseSitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
}

/** Finder schema.org Product i en produktside (JSON-LD). */
export function parseProductJsonLd(html: string, pageUrl: string, merchant: string): CatalogProduct | null {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: any;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const nodes: any[] = Array.isArray(data) ? data : data?.["@graph"] ?? [data];
    for (const n of nodes) {
      const type = n?.["@type"];
      if (!(type === "Product" || (Array.isArray(type) && type.includes("Product")))) continue;
      const offers = Array.isArray(n.offers) ? n.offers : n.offers ? [n.offers] : [];
      const offer = offers[0]?.["@type"] === "AggregateOffer" ? { ...offers[0], price: offers[0].lowPrice } : offers[0];
      const price = offer?.price !== undefined ? Number(String(offer.price).replace(",", ".")) : NaN;
      const avail = String(offer?.availability ?? "");
      const image = Array.isArray(n.image) ? n.image[0] : typeof n.image === "object" ? n.image?.url : n.image;
      const brand = typeof n.brand === "object" ? n.brand?.name : n.brand;
      const id = n.sku || n.productID || n.gtin13 || n.gtin || pageUrl;
      if (!n.name) continue;
      return {
        external_id: `site-${String(id).slice(0, 180)}`,
        merchant,
        name: String(n.name).slice(0, 500),
        description: stripHtml(n.description),
        price: isFinite(price) ? price : null,
        old_price: null,
        image_url: image ? String(image) : null,
        category: n.category ? String(n.category) : null,
        brand: brand ? String(brand) : null,
        ean: n.gtin13 || n.gtin || null,
        in_stock: avail ? /InStock|LimitedAvailability|PreOrder/i.test(avail) : null,
        stock_quantity: null,
        affiliate_url: null,
        product_url: n.url && /^https:\/\//.test(n.url) ? n.url : pageUrl,
        raw: null as any,
        trend_rank: null,
      };
    }
  }
  return null;
}

/** Roterende udsnit af butikkens produkter via sitemap (cursor flyttes hver dag). */
export async function fetchSitemapSample(
  catalogUrl: string,
  merchant: string,
  cursor: number,
  sample = 25,
  budgetMs = 90_000,
): Promise<{ products: CatalogProduct[]; nextCursor: number; total: number }> {
  const started = Date.now();
  const base = baseOf(catalogUrl);
  const robots = await get(`${base}/robots.txt`).then((r) => r.text()).catch(() => "");
  const sitemaps = [...robots.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  let index = sitemaps[0] ?? `${base}/sitemap.xml`;
  let locs = parseSitemapLocs(await (await get(index)).text());
  // Sitemap-index → vælg produkt-sitemaps
  if (locs.length && locs.every((l) => /\.xml(\?|$)/i.test(l))) {
    const productMaps = locs.filter((l) => /product/i.test(l) && !/group|categor|brand/i.test(l));
    const urls: string[] = [];
    for (const sm of productMaps.length ? productMaps : locs) {
      urls.push(...parseSitemapLocs(await (await get(sm)).text()));
      if (urls.length > 50_000) break;
    }
    locs = urls;
  }
  locs = locs.filter((l) => l.startsWith(base));
  const total = locs.length;
  const products: CatalogProduct[] = [];
  let i = 0;
  const take = Math.min(sample, total);
  for (; i < take; i++) {
    if (Date.now() - started > budgetMs) break;
    const url = locs[(cursor + i) % total];
    try {
      const html = await (await get(url, 15_000)).text();
      const p = parseProductJsonLd(html, url, merchant);
      if (p) products.push(p);
    } catch {
      // enkelte sider der fejler springes over
    }
  }
  return { products, nextCursor: total ? (cursor + i) % total : 0, total };
}
