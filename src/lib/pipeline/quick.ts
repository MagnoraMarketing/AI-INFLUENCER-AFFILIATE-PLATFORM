// "Lav salgsvideo": vælg en Partner-Ads-kampagne og (valgfrit) indsæt et produktlink.
// Uden link vælges kampagnens bedste produkt (trend + forventet indtjening).
import { one, query } from "../db";
import { deeplinkTemplateFrom, parsePartnerAdsLink } from "../partnerads/links";
import { getSetting, setSetting } from "../settings";
import { fetchProductFromUrl, hostKey, productUrlFrom } from "../shops/catalog";
import { upsertProducts } from "./partnerads";
import { createProjectForProduct } from "./content";

export async function createSalesVideo(programId: number, linkInput: string): Promise<{ projectId: number; productName: string }> {
  let link = linkInput.trim();
  const program = await one<any>("SELECT * FROM affiliate_programs WHERE id=$1", [programId]);
  if (!program) throw new Error("Vælg en kampagne");
  if (!program.is_approved) throw new Error(`${program.merchant} er ikke godkendt hos Partner-Ads`);
  // Et indsat Partner-Ads-link (med banner-ID) gemmes på kampagnen – så skal det kun indsættes én gang.
  const pa = parsePartnerAdsLink(link);
  const template = pa?.bannerId ? deeplinkTemplateFrom(link) : null;
  if (template && template !== program.deeplink_template) {
    const hasProduct = !!productUrlFrom(link);
    if (program.deeplink_template && !hasProduct) {
      throw new Error(`${program.merchant} har allerede et andet affiliate-link (banner). Indsæt produktlinket i stedet.`);
    }
    await query("UPDATE affiliate_programs SET deeplink_template=$2 WHERE id=$1", [programId, template]);
    program.deeplink_template = template;
    if (!(await getSetting("partnerads_partner_id"))) await setSetting("partnerads_partner_id", pa!.partnerId);
  }
  if (!program.deeplink_template) {
    throw new Error(`Første gang for ${program.merchant}: indsæt affiliate-linket fra Partner-Ads (Reklameudvalg → Affiliatelinks) i feltet`);
  }
  if (pa && !productUrlFrom(link)) link = ""; // rent affiliate-link uden produkt → vælg bedste produkt

  let productId: number;
  if (link.trim()) {
    const url = productUrlFrom(link);
    if (!url) throw new Error("Produktlinket kunne ikke læses – kopiér adressen fra butikkens produktside");
    const shop = program.catalog_url || (program.program_url && !/partner-ads\.com/i.test(program.program_url) ? program.program_url : null);
    if (shop && hostKey(shop) !== hostKey(url)) {
      throw new Error(`Linket er fra ${hostKey(url)}, men kampagnen er ${program.merchant} (${hostKey(shop)})`);
    }
    const p = await fetchProductFromUrl(url, program.merchant);
    await upsertProducts(programId, program, [p], "link");
    const row = await one<any>("SELECT id FROM products WHERE merchant=$1 AND external_id=$2", [program.merchant, p.external_id]);
    productId = Number(row!.id);
  } else {
    const best = await one<any>(
      `SELECT id FROM products WHERE program_id=$1 AND NOT is_excluded AND in_stock IS NOT FALSE
       ORDER BY score DESC NULLS LAST, trend_rank ASC NULLS LAST, id LIMIT 1`,
      [programId],
    );
    if (!best) throw new Error(`Ingen produkter fra ${program.merchant} endnu – tryk "Importér nu" på Partner-Ads-siden eller indsæt et produktlink`);
    productId = Number(best.id);
  }
  const product = await one<any>("SELECT name FROM products WHERE id=$1", [productId]);
  const projectId = await createProjectForProduct(productId);
  return { projectId, productName: product!.name };
}
