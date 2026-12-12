// PRODUCT INTELLIGENCE ENGINE – rangerer efter forventet nettoindtjening.
// Hver komponent markeres som "actual" (målt) eller "estimate".
import { CATEGORY_VIDEO_FIT, classifyCategory, CategoryKey } from "../content/categories";

export interface RankInput {
  price: number | null;
  in_stock: boolean | null;
  category: string | null;
  name: string;
  description: string | null;
  image_url: string | null;
  commission_pct: number | null; // reel sats fra Partner-Ads, hvis kendt
  commission_fixed?: number | null; // fast beløb pr. lead/salg (lead-programmer)
  is_service?: boolean;
  commission_is_estimate: boolean;
  default_commission_pct: number;
  // historik (faktiske tal)
  hist_clicks: number;
  hist_conversions: number;
  hist_commission: number;
  merchant_clicks: number;
  merchant_conversions: number;
  // konkurrence/mætning
  same_category_recent_videos: number;
  product_recent_videos: number;
  production_cost_dkk: number;
  /** Placering i butikkens "populære produkter" (1 = mest populær). */
  trend_rank?: number | null;
  /** Har produktet et sporbart Partner-Ads-link? Uden det tjenes der intet. */
  has_tracking?: boolean;
}

export interface RankResult {
  score: number;
  expected_earnings: number;
  breakdown: Record<string, { value: number | string | null; source: "actual" | "estimate" | "rule" }>;
}

const BASELINE_CLICKS_PER_VIDEO = 25; // estimat for ny konto
const BASELINE_CR = 0.012; // 1,2 % konvertering – estimat
const BASELINE_LEAD_CR = 0.03; // 3 % for gratis tilbud/leads – estimat

export function rankProduct(p: RankInput): RankResult {
  const bd: RankResult["breakdown"] = {};
  const cat: CategoryKey = classifyCategory(p.category, p.name, p.description);
  bd.category = { value: cat, source: "rule" };

  if (p.has_tracking === false) {
    bd.excluded = { value: "Mangler affiliate-link (indsæt det fra Partner-Ads)", source: "rule" };
    return { score: 0, expected_earnings: 0, breakdown: bd };
  }
  if (p.in_stock === false) {
    bd.excluded = { value: "Ikke på lager", source: "actual" };
    return { score: 0, expected_earnings: 0, breakdown: bd };
  }
  const isLead = (p.commission_fixed ?? 0) > 0;
  if (!isLead && (!p.price || p.price <= 0)) {
    bd.excluded = { value: "Ingen pris", source: "actual" };
    return { score: 0, expected_earnings: 0, breakdown: bd };
  }

  let commissionPerSale: number;
  if (isLead) {
    commissionPerSale = p.commission_fixed!;
    bd.commission_fixed = { value: commissionPerSale, source: p.commission_is_estimate ? "estimate" : "actual" };
  } else {
    const pct = p.commission_pct ?? p.default_commission_pct;
    bd.commission_pct = { value: pct, source: p.commission_pct !== null && !p.commission_is_estimate ? "actual" : "estimate" };
    commissionPerSale = (p.price! * pct) / 100;
  }
  bd.commission_per_sale = { value: round(commissionPerSale), source: (isLead ? bd.commission_fixed : bd.commission_pct).source };

  // Konverteringsrate: produkthistorik > forhandlerhistorik > baseline
  let cr = isLead ? BASELINE_LEAD_CR : BASELINE_CR;
  let crSource: "actual" | "estimate" = "estimate";
  if (p.hist_clicks >= 50) {
    cr = p.hist_conversions / p.hist_clicks;
    crSource = "actual";
  } else if (p.merchant_clicks >= 100) {
    cr = p.merchant_conversions / p.merchant_clicks;
    crSource = "actual";
  }
  bd.conversion_rate = { value: round(cr, 4), source: crSource };

  const fit = CATEGORY_VIDEO_FIT[cat];
  bd.video_fit = { value: fit, source: "estimate" };
  let clicks = BASELINE_CLICKS_PER_VIDEO * fit;
  // prisfølsomhed: meget dyre produkter klikkes, men købes sjældnere på impuls
  const price = p.price ?? 0;
  const priceFactor = isLead ? 1 : price < 80 ? 0.6 : price <= 1500 ? 1 : price <= 4000 ? 0.75 : 0.5;
  bd.price_factor = { value: priceFactor, source: "rule" };
  const competition = Math.max(0.4, 1 - 0.1 * p.same_category_recent_videos);
  bd.competition_factor = { value: round(competition, 2), source: "rule" };
  const freshness = p.product_recent_videos > 0 ? 0.3 : 1;
  bd.freshness_factor = { value: freshness, source: "rule" };
  const visual = p.image_url || isLead ? 1 : 0.7;
  bd.has_image = { value: p.image_url ? "ja" : "nej", source: "actual" };
  // Trend: butikkens egne "populære produkter" sælger bedst – top 1 får +60 %, aftagende til 0 ved nr. 150
  const trend = p.trend_rank && p.trend_rank > 0 ? 1 + 0.6 * Math.max(0, 1 - (p.trend_rank - 1) / 150) : 1;
  if (p.trend_rank) bd.trend = { value: `#${p.trend_rank} hos butikken (×${round(trend, 2)})`, source: "actual" };
  clicks = clicks * competition * freshness * visual * trend;
  bd.expected_clicks = { value: round(clicks, 1), source: "estimate" };

  const gross = clicks * cr * commissionPerSale * priceFactor;
  const net = gross - p.production_cost_dkk;
  bd.expected_gross_dkk = { value: round(gross), source: "estimate" };
  bd.production_cost_dkk = { value: p.production_cost_dkk, source: "rule" };
  if (p.hist_commission > 0) bd.historical_commission_dkk = { value: round(p.hist_commission), source: "actual" };

  // Score: forventet netto + bonus for dokumenteret historisk kommission
  const score = Math.max(0, net + 0.25 * p.hist_commission);
  return { score: round(score, 4), expected_earnings: round(net), breakdown: bd };
}

function round(n: number, d = 2) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
