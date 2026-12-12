import { query } from "../db";
import { getSettings } from "../settings";
import { rankProduct } from "../products/ranking";
import { classifyCategory } from "../content/categories";

/** Rangerer alle produkter fra GODKENDTE programmer. */
export async function rankAllProducts() {
  const s = await getSettings();
  const rows = await query<any>(
    `SELECT p.*, ap.deeplink_template, ap.commission_value, ap.commission_type, ap.lead_value, ap.commission_is_estimate,
       COALESCE(h.clicks,0) AS hist_clicks, COALESCE(h.convs,0) AS hist_conversions, COALESCE(h.comm,0) AS hist_commission,
       COALESCE(m.clicks,0) AS merchant_clicks, COALESCE(m.convs,0) AS merchant_conversions,
       COALESCE(r.cnt,0) AS product_recent_videos
     FROM products p
     JOIN affiliate_programs ap ON ap.id = p.program_id AND ap.is_approved AND ap.is_active
     LEFT JOIN LATERAL (
       SELECT (SELECT count(*) FROM affiliate_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id WHERE l.product_id=p.id AND NOT c.is_bot) AS clicks,
              (SELECT count(*) FROM affiliate_conversions v WHERE v.product_id=p.id) AS convs,
              (SELECT COALESCE(sum(cm.amount),0) FROM affiliate_commissions cm JOIN affiliate_conversions v ON v.id=cm.conversion_id WHERE v.product_id=p.id AND cm.is_actual) AS comm
     ) h ON true
     LEFT JOIN LATERAL (
       SELECT (SELECT count(*) FROM affiliate_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id JOIN products p2 ON p2.id=l.product_id WHERE p2.merchant=p.merchant AND NOT c.is_bot) AS clicks,
              (SELECT count(*) FROM affiliate_conversions v WHERE v.merchant=p.merchant OR v.product_id IN (SELECT id FROM products WHERE merchant=p.merchant)) AS convs
     ) m ON true
     LEFT JOIN LATERAL (
       SELECT count(*) AS cnt FROM video_projects vp WHERE vp.product_id=p.id AND vp.created_at > now() - interval '14 days'
     ) r ON true
     WHERE NOT p.is_excluded`,
  );
  // Mætning pr. kategori de sidste 7 dage
  const recentCats = await query<any>(
    `SELECT p.category, p.name, p.description FROM video_projects vp JOIN products p ON p.id=vp.product_id WHERE vp.created_at > now() - interval '7 days'`,
  );
  const catCount = new Map<string, number>();
  for (const r of recentCats) {
    const c = classifyCategory(r.category, r.name, r.description);
    catCount.set(c, (catCount.get(c) ?? 0) + 1);
  }
  const allowed = s.allowed_categories?.length ? new Set(s.allowed_categories) : null;
  const updates: any[] = [];
  for (const p of rows) {
    const cat = classifyCategory(p.category, p.name, p.description);
    const res = rankProduct({
      price: p.price !== null ? Number(p.price) : null,
      in_stock: p.in_stock,
      category: p.category,
      name: p.name,
      description: p.description,
      image_url: p.image_url,
      commission_pct: p.commission_type === "percent" && p.commission_value !== null ? Number(p.commission_value) : null,
      commission_fixed: p.commission_type === "fixed" && p.lead_value !== null ? Number(p.lead_value) : null,
      is_service: p.is_service,
      commission_is_estimate: p.commission_is_estimate,
      default_commission_pct: Number(s.default_commission_percent),
      hist_clicks: Number(p.hist_clicks),
      hist_conversions: Number(p.hist_conversions),
      hist_commission: Number(p.hist_commission),
      merchant_clicks: Number(p.merchant_clicks),
      merchant_conversions: Number(p.merchant_conversions),
      same_category_recent_videos: catCount.get(cat) ?? 0,
      product_recent_videos: Number(p.product_recent_videos),
      production_cost_dkk: 0,
      trend_rank: p.trend_rank ?? null,
      has_tracking: !!p.deeplink_template || /partner-ads\.com/i.test(p.manual_affiliate_url || p.affiliate_url || ""),
    });
    const score = allowed && !allowed.has(cat) ? 0 : res.score;
    updates.push({ id: p.id, score, expected_earnings: res.expected_earnings, breakdown: res.breakdown });
  }
  for (let i = 0; i < updates.length; i += 500) {
    await query(
      `UPDATE products p SET score=x.score, expected_earnings=x.expected_earnings, score_breakdown=x.breakdown, ranked_at=now()
       FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, score numeric, expected_earnings numeric, breakdown jsonb) WHERE p.id=x.id`,
      [JSON.stringify(updates.slice(i, i + 500))],
    );
  }
  // Produkter fra ikke-godkendte programmer får score 0
  await query(
    `UPDATE products SET score=0, ranked_at=now() WHERE program_id IS NULL OR program_id IN (SELECT id FROM affiliate_programs WHERE NOT is_approved OR NOT is_active)`,
  );
  return { ranked: updates.length };
}
