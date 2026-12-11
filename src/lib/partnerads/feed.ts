// Partner-Ads produktfeed (XML). Tag-navne varierer mellem feeds, så vi mapper aliaser.
import { findRecords, parseNumber, parseXml } from "./xml";

export interface FeedProduct {
  external_id: string;
  merchant: string;
  name: string;
  description: string | null;
  price: number | null;
  old_price: number | null;
  image_url: string | null;
  category: string | null;
  brand: string | null;
  ean: string | null;
  in_stock: boolean | null;
  stock_quantity: number | null;
  affiliate_url: string | null;
  product_url: string | null;
  raw: Record<string, unknown>;
}

const ALIASES: Record<string, string[]> = {
  id: ["produktid", "productid", "product_id", "varenummer", "varenr", "id", "sku", "itemid", "g:id"],
  name: ["produktnavn", "productname", "product_name", "navn", "title", "name", "titel", "g:title"],
  description: ["beskrivelse", "produktbeskrivelse", "productdescription", "description", "g:description"],
  price: ["nypris", "pris", "price", "salgspris", "g:sale_price", "g:price"],
  old_price: ["glpris", "gammelpris", "oldprice", "old_price", "normalpris", "vejledendepris"],
  image: ["billedurl", "billede", "pictureurl", "imageurl", "image_url", "image", "g:image_link"],
  category: ["kategorinavn", "kategori", "category", "categoryname", "g:product_type", "g:google_product_category"],
  brand: ["brand", "maerke", "mærke", "producent", "manufacturer", "g:brand"],
  ean: ["ean", "gtin", "g:gtin"],
  stock: ["lagerstatus", "stockstatus", "lager", "instock", "availability", "g:availability"],
  stock_qty: ["lagerantal", "stockquantity", "stock_quantity", "antal"],
  tracked_url: ["vareurl", "trackingurl", "affiliateurl", "klikurl", "deeplink"],
  product_url: ["producturl", "product_url", "url", "link", "g:link"],
  merchant: ["forhandler", "merchant", "shop", "butik", "programnavn"],
};

function get(rec: Record<string, any>, key: keyof typeof ALIASES): string | null {
  const lower: Record<string, any> = {};
  for (const [k, v] of Object.entries(rec)) lower[k.toLowerCase()] = v;
  for (const a of ALIASES[key]) {
    const v = lower[a];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return typeof v === "object" ? String(v["#text"] ?? "") || null : String(v).trim();
    }
  }
  return null;
}

export function parseStock(v: string | null): boolean | null {
  if (v === null) return null;
  const s = v.toLowerCase();
  if (/^(ja|yes|true|1|på lager|in stock|instock|in_stock|lager)$/.test(s) || /på lager|in stock/.test(s)) return true;
  if (/^(nej|no|false|0|out of stock|outofstock|out_of_stock|udsolgt|ikke på lager)$/.test(s) || /udsolgt|ikke på lager|out of stock/.test(s)) return false;
  const n = Number(s);
  if (isFinite(n)) return n > 0;
  return null;
}

export function parseFeed(xml: string, fallbackMerchant: string): FeedProduct[] {
  const doc = parseXml(xml);
  const records = findRecords(doc, ["produkt", "product", "item", "vare", "entry"]);
  const out: FeedProduct[] = [];
  const seen = new Set<string>();
  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const name = get(rec, "name");
    const tracked = get(rec, "tracked_url");
    const productUrl = get(rec, "product_url");
    const id = get(rec, "id") ?? get(rec, "ean") ?? productUrl ?? tracked;
    if (!name || !id) continue;
    const merchant = get(rec, "merchant") ?? fallbackMerchant;
    const key = `${merchant}::${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const qty = parseNumber(get(rec, "stock_qty"));
    const stockText = get(rec, "stock");
    const isTracked = (u: string | null) => !!u && /partner-ads\.com/i.test(u);
    out.push({
      external_id: id.slice(0, 200),
      merchant: merchant.slice(0, 200),
      name: name.slice(0, 500),
      description: get(rec, "description")?.slice(0, 5000) ?? null,
      price: parseNumber(get(rec, "price")),
      old_price: parseNumber(get(rec, "old_price")),
      image_url: get(rec, "image"),
      category: get(rec, "category"),
      brand: get(rec, "brand"),
      ean: get(rec, "ean"),
      in_stock: stockText !== null ? parseStock(stockText) : qty !== null ? qty > 0 : null,
      stock_quantity: qty !== null ? Math.round(qty) : null,
      affiliate_url: isTracked(tracked) ? tracked : isTracked(productUrl) ? productUrl : null,
      product_url: !isTracked(productUrl) ? productUrl : !isTracked(tracked) ? tracked : null,
      raw: rec,
    });
  }
  return out;
}

/** Bygger et sporbart affiliate-link med sub-ID (Partner-Ads: uid). */
export function buildTrackedUrl(opts: {
  affiliateUrl: string | null;
  productUrl: string | null;
  deeplinkTemplate: string | null;
  subIdParam: string;
  subId: string;
}): string | null {
  let base = opts.affiliateUrl;
  if (!base && opts.deeplinkTemplate && opts.productUrl) {
    base = opts.deeplinkTemplate.replace("{url}", encodeURIComponent(opts.productUrl));
  }
  if (!base) return null;
  try {
    const u = new URL(base);
    if (/partner-ads\.com$/i.test(u.hostname)) u.searchParams.set(opts.subIdParam || "uid", opts.subId);
    return u.toString();
  } catch {
    return null;
  }
}
