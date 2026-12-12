// Forstår de affiliate-links, Partner-Ads viser under "Reklameudvalg / Affiliatelinks":
//   https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900[&htmlurl=PRODUKTLINK]
//   https://www.partner-ads.com/dk/c/p/52168/b/106900/[PRODUKTLINK]
// og feed-links (feed_udlaes.php?partnerid=…&bannerid=…&feedid=…).

export interface PartnerAdsLinkInfo {
  partnerId: string;
  bannerId: string | null;
  feedId: string | null;
}

const PA_HOST = /(^|\.)partner-ads\.com$/i;

/** Udtrækker partner-ID (og banner-/feed-ID) fra et Partner-Ads-link. Returnerer null hvis det ikke er et. */
export function parsePartnerAdsLink(input: string | null | undefined): PartnerAdsLinkInfo | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!PA_HOST.test(u.hostname)) return null;
  const digits = (v: string | null | undefined) => (v && /^\d+$/.test(v) ? v : null);

  const partnerId = digits(u.searchParams.get("partnerid"));
  if (partnerId) {
    return { partnerId, bannerId: digits(u.searchParams.get("bannerid")), feedId: digits(u.searchParams.get("feedid")) };
  }
  // Kort format til Instagram/Facebook: /dk/c/p/<partnerid>/b/<bannerid>/<produktlink>
  const m = /\/c\/p\/(\d+)(?:\/b\/(\d+))?/i.exec(u.pathname);
  if (m) return { partnerId: m[1], bannerId: m[2] ?? null, feedId: null };
  return null;
}

/** Bygger deeplink-skabelonen ({url} = produktets adresse) ud fra et indsat affiliate-link. */
export function deeplinkTemplateFrom(input: string): string | null {
  const info = parsePartnerAdsLink(input);
  if (!info?.bannerId) return null;
  return `https://www.partner-ads.com/dk/klikbanner.php?partnerid=${info.partnerId}&bannerid=${info.bannerId}&htmlurl={url}`;
}

/** Accepterer enten et rent partner-ID (tal) eller et vilkårligt Partner-Ads-link. */
export function partnerIdFrom(input: string | null | undefined): string | null {
  const v = (input ?? "").trim();
  if (/^\d+$/.test(v)) return v;
  return parsePartnerAdsLink(v)?.partnerId ?? null;
}

/** Produktets affiliate-link uden video-ID: eget link, feed-link eller kampagnens skabelon + produktets adresse. */
export function productAffiliateLink(p: { manual_affiliate_url?: string | null; affiliate_url?: string | null; product_url?: string | null }, template: string | null): string | null {
  if (p.manual_affiliate_url) return p.manual_affiliate_url;
  if (p.affiliate_url) return p.affiliate_url;
  if (template && p.product_url) return template.replace("{url}", encodeURIComponent(p.product_url));
  return null;
}

/** Renser et indtastet affiliate-link: kun https, og et evt. gammelt video-ID (uid) fjernes – det sættes pr. video. */
export function cleanAffiliateLink(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol === "http:") u.protocol = "https:";
  if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
  u.searchParams.delete("uid");
  return u.toString();
}
