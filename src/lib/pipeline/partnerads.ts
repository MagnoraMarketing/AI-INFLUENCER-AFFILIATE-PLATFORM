import { query, one } from "../db";
import { env } from "../env";
import { log, errMsg } from "../logger";
import { getSettings, setSetting } from "../settings";
import { partnerIdFrom } from "../partnerads/links";
import { fetchPartnerAds } from "../partnerads/xml";
import { parseFeed, FeedProduct } from "../partnerads/feed";
import { fetchShopify, fetchSitemapSample } from "../shops/catalog";
import { fetchPrograms } from "../partnerads/programs";
import { fetchClicks, parseSalesCsv, parseSalesXml, ParsedSale } from "../partnerads/reports";

/** Opdaterer metadata for GODKENDTE programmer. Låste provisioner overskrives aldrig. */
export async function syncPrograms() {
  const key = env("PARTNERADS_KEY");
  if (!key) throw new Error("PARTNERADS_KEY er ikke sat");
  const programs = await fetchPrograms(key);
  const approved = await query<any>("SELECT * FROM affiliate_programs WHERE network='partner-ads' AND is_approved");
  let updated = 0;
  for (const ap of approved) {
    const p = programs.find((x) => x.programid === ap.external_program_id);
    if (!p) continue;
    await query(
      `UPDATE affiliate_programs SET program_url=COALESCE($2, program_url), category=COALESCE($3, category), cookie_days=COALESCE($4, cookie_days),
         click_rate=$5, lead_rate=$6,
         commission_value = CASE WHEN commission_locked THEN commission_value ELSE $7 END,
         commission_is_estimate = CASE WHEN commission_locked THEN commission_is_estimate ELSE false END
       WHERE id=$1`,
      [ap.id, p.programurl, p.kategorinavn, p.cookietid, p.kliksats, p.leadsats, p.provision],
    );
    updated++;
  }
  await log("info", "partner-ads", `Programmer synkroniseret: ${updated} godkendte opdateret`);
  return { updated, networkPrograms: programs.length };
}

// Partner-Ads' feed kræver partnerid, bannerid OG feedid (verificeret: uden feedid svarer de
// "Fejl: feedid mangler"), så feed-URL'en skal kopieres fra panelet (Værktøjer → Produktfeeds).
function feedUrlFor(program: any): string | null {
  return program.feed_url || null;
}

/** Importerer produktfeed for ét godkendt program. Dubletter undgås via (merchant, external_id). */
export async function importFeed(programId: number) {
  const s = await getSettings();
  const program = await one<any>("SELECT * FROM affiliate_programs WHERE id=$1", [programId]);
  if (!program) throw new Error("Program findes ikke");
  if (!program.is_approved) throw new Error(`Program ${program.merchant} er ikke godkendt – import afvist`);
  const url = feedUrlFor(program);
  // Lær partner-ID'et fra feed-URL'en, hvis det ikke er sat endnu.
  const pid = url ? partnerIdFrom(url) : null;
  if (pid && !s.partnerads_partner_id) await setSetting("partnerads_partner_id", pid);
  if (!url) {
    await query(`UPDATE affiliate_programs SET last_import_status=$2 WHERE id=$1`, [programId, "Mangler feed-URL – kopiér den fra Partner-Ads → Værktøjer → Produktfeeds"]);
    return { imported: 0, skipped: "no-feed-url" };
  }
  const started = new Date();
  try {
    const xml = await fetchPartnerAds(url, 55_000);
    const items = parseFeed(xml, program.merchant);
    const n = await upsertProducts(programId, program, items, "feed");
    // Produkter der forsvandt fra feedet markeres som ikke på lager
    await query(
      `UPDATE products SET in_stock=false, updated_at=now() WHERE program_id=$1 AND NOT is_service AND last_seen_at < $2`,
      [programId, started.toISOString()],
    );
    await query(
      `UPDATE affiliate_programs SET last_import_at=now(), last_import_status='OK', last_import_count=$2 WHERE id=$1`,
      [programId, n],
    );
    await log("info", "partner-ads", `Feed importeret: ${program.merchant} (${n} produkter)`);
    return { imported: n };
  } catch (e) {
    await query(`UPDATE affiliate_programs SET last_import_at=now(), last_import_status=$2 WHERE id=$1`, [programId, `Fejl: ${errMsg(e)}`.slice(0, 500)]);
    throw e;
  }
}

/** Fælles upsert for feed- og katalogprodukter. Dubletter undgås via (merchant, external_id). */
export async function upsertProducts(programId: number, program: any, all: Array<FeedProduct & { trend_rank?: number | null }>, source: string) {
  const seen = new Set<string>();
  const items = all.filter((x) => !seen.has(x.external_id) && !!seen.add(x.external_id));
  let n = 0;
  for (let i = 0; i < items.length; i += 200) {
    const batch = items.slice(i, i + 200);
    await query(
      `INSERT INTO products (program_id, external_id, merchant, name, description, price, old_price, image_url, category, brand, ean,
          in_stock, stock_quantity, affiliate_url, product_url, trend_rank, source, last_seen_at, updated_at)
       SELECT $1, x.external_id, $2, x.name, x.description, x.price, x.old_price, x.image_url, COALESCE(x.category, $3), x.brand, x.ean,
          x.in_stock, x.stock_quantity, x.affiliate_url, x.product_url, x.trend_rank, $5, now(), now()
       FROM jsonb_to_recordset($4::jsonb) AS x(external_id text, name text, description text, price numeric, old_price numeric,
          image_url text, category text, brand text, ean text, in_stock boolean, stock_quantity int, affiliate_url text, product_url text, trend_rank int)
       ON CONFLICT (merchant, external_id) DO UPDATE SET
          name=EXCLUDED.name, description=EXCLUDED.description, price=EXCLUDED.price, old_price=EXCLUDED.old_price,
          image_url=EXCLUDED.image_url, category=EXCLUDED.category, brand=EXCLUDED.brand, ean=EXCLUDED.ean,
          in_stock=EXCLUDED.in_stock, stock_quantity=EXCLUDED.stock_quantity, affiliate_url=EXCLUDED.affiliate_url,
          product_url=EXCLUDED.product_url, trend_rank=EXCLUDED.trend_rank, source=EXCLUDED.source,
          program_id=EXCLUDED.program_id, last_seen_at=now(), updated_at=now()`,
      [programId, program.merchant, program.category, JSON.stringify(batch.map((b) => ({ ...b, raw: null, trend_rank: b.trend_rank ?? null }))), source],
    );
    n += batch.length;
  }
  return n;
}

/** Henter produkter direkte fra butikkens offentlige katalog (Shopify eller sitemap). */
export async function importCatalog(programId: number) {
  const program = await one<any>("SELECT * FROM affiliate_programs WHERE id=$1", [programId]);
  if (!program) throw new Error("Program findes ikke");
  if (!program.is_approved) throw new Error(`Program ${program.merchant} er ikke godkendt – import afvist`);
  if (!program.catalog_url) return { imported: 0, skipped: "no-catalog-url" };
  const started = new Date();
  try {
    let items;
    let status;
    if (program.catalog_type === "shopify") {
      items = await fetchShopify(program.catalog_url, program.merchant, program.trending_collection, 250);
      status = `OK (butik, ${program.trending_collection ? "populære produkter" : "katalog"})`;
    } else {
      const r = await fetchSitemapSample(program.catalog_url, program.merchant, Number(program.catalog_cursor ?? 0), 25);
      items = r.products;
      await query("UPDATE affiliate_programs SET catalog_cursor=$2 WHERE id=$1", [programId, r.nextCursor]);
      status = `OK (butik, udsnit ${r.nextCursor}/${r.total})`;
    }
    const n = await upsertProducts(programId, program, items, program.catalog_type === "shopify" ? "shopify" : "sitemap");
    // Trend-placering gælder kun for den seneste liste
    await query(`UPDATE products SET trend_rank=NULL WHERE program_id=$1 AND trend_rank IS NOT NULL AND last_seen_at < $2`, [programId, started.toISOString()]);
    await query(`UPDATE affiliate_programs SET last_import_at=now(), last_import_status=$2, last_import_count=$3 WHERE id=$1`, [programId, status, n]);
    await log("info", "catalog", `Katalog importeret: ${program.merchant} (${n} produkter)`);
    return { imported: n };
  } catch (e) {
    await query(`UPDATE affiliate_programs SET last_import_at=now(), last_import_status=$2 WHERE id=$1`, [programId, `Fejl (butik): ${errMsg(e)}`.slice(0, 500)]);
    throw e;
  }
}

/** Vælger den bedste kilde: officielt Partner-Ads-feed hvis sat, ellers butikkens katalog. */
export async function importProducts(programId: number) {
  const program = await one<any>("SELECT feed_url, catalog_url FROM affiliate_programs WHERE id=$1", [programId]);
  if (program?.feed_url) return importFeed(programId);
  if (program?.catalog_url) return importCatalog(programId);
  return importFeed(programId); // registrerer "mangler feed-URL"
}

/** Partner-Ads klikoversigt → affiliate_clicks for vores sub-ID'er (uid). Dubletter undgås. */
export async function importPartnerAdsClicks() {
  const key = env("PARTNERADS_KEY");
  if (!key) throw new Error("PARTNERADS_KEY er ikke sat");
  const clicks = await fetchClicks(key);
  let n = 0;
  const occurrences = new Map<string, number>();
  for (const c of clicks) {
    if (!c.uid || !c.clicked_at) continue;
    const baseRef = `${c.programid}|${c.uid}|${c.clicked_at.toISOString()}`;
    const occ = (occurrences.get(baseRef) ?? 0) + 1;
    occurrences.set(baseRef, occ);
    const link = await one<any>("SELECT id FROM affiliate_links WHERE sub_id=$1", [c.uid]);
    if (!link) continue;
    const res = await query(
      `INSERT INTO affiliate_clicks (affiliate_link_id, clicked_at, source, external_ref, network_reported_sale)
       VALUES ($1,$2,'partner-ads',$3,$4) ON CONFLICT (source, external_ref) DO NOTHING RETURNING id`,
      [link.id, c.clicked_at.toISOString(), `${baseRef}|${occ}`, c.sale],
    );
    n += res.length;
  }
  return { fetched: clicks.length, stored: n };
}

export async function storeSales(sales: ParsedSale[], source: string) {
  let stored = 0;
  for (const s of sales) {
    const link = s.sub_id ? await one<any>("SELECT id, product_id FROM affiliate_links WHERE sub_id=$1", [s.sub_id]) : null;
    const conv = await one<any>(
      `INSERT INTO affiliate_conversions (external_id, source, affiliate_link_id, product_id, merchant, sub_id, order_value, status, converted_at, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
       ON CONFLICT (source, external_id) DO UPDATE SET status=EXCLUDED.status, order_value=EXCLUDED.order_value,
         affiliate_link_id=COALESCE(affiliate_conversions.affiliate_link_id, EXCLUDED.affiliate_link_id),
         product_id=COALESCE(affiliate_conversions.product_id, EXCLUDED.product_id)
       RETURNING id`,
      [s.external_id, source, link?.id ?? null, link?.product_id ?? null, s.program, s.sub_id, s.order_value, s.status, s.converted_at?.toISOString() ?? null, JSON.stringify(s.raw)],
    );
    if (conv && s.commission !== null) {
      await query(
        `INSERT INTO affiliate_commissions (conversion_id, amount, status, is_actual) VALUES ($1,$2,$3,true)
         ON CONFLICT (conversion_id) DO UPDATE SET amount=EXCLUDED.amount, status=EXCLUDED.status`,
        [conv.id, s.commission, s.status],
      );
    }
    stored++;
  }
  return stored;
}

/** Salgsrapport via konfigureret XML-URL (fra Partner-Ads → Data-eksport/API). */
export async function importSalesReport() {
  const s = await getSettings();
  if (!s.partnerads_report_url) return { skipped: "Ingen salgsrapport-URL konfigureret – brug CSV-import" };
  let url = s.partnerads_report_url;
  if (url.includes("{key}")) url = url.replace("{key}", encodeURIComponent(env("PARTNERADS_KEY") ?? ""));
  const xml = await fetchPartnerAds(url);
  const sales = parseSalesXml(xml);
  return { parsed: sales.length, stored: await storeSales(sales, "partner-ads-xml") };
}

export async function importSalesCsv(text: string) {
  const sales = parseSalesCsv(text);
  const stored = await storeSales(sales, "csv");
  await log("info", "partner-ads", `CSV-import: ${stored} salg gemt`);
  return { parsed: sales.length, stored };
}
