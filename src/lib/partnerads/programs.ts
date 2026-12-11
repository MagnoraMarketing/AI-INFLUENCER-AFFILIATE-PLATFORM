// Partner-Ads programoversigt (verificeret format: <partnerprogrammer><program>…).
import { fetchPartnerAds, findRecords, parseNumber, parseXml } from "./xml";

export interface PaProgram {
  programid: string;
  programnavn: string;
  programurl: string | null;
  kategorinavn: string | null;
  provision: number | null; // procent
  kliksats: number | null;
  leadsats: number | null;
  cookietid: number | null;
  status: string | null;
}

export const PA_BASE = "https://www.partner-ads.com/dk";

export function parsePrograms(xml: string): PaProgram[] {
  const recs = findRecords(parseXml(xml), ["program"]);
  return recs
    .filter((r) => r && r.programid && r.programnavn)
    .map((r) => ({
      programid: String(r.programid),
      programnavn: String(r.programnavn).trim(),
      programurl: r.programurl ? String(r.programurl) : null,
      kategorinavn: r.kategorinavn ? String(r.kategorinavn) : null,
      provision: parseNumber(r.provision),
      kliksats: parseNumber(r.kliksats),
      leadsats: parseNumber(r.leadsats),
      cookietid: parseNumber(r.cookietid),
      status: r.status ? String(r.status) : null,
    }));
}

export async function fetchPrograms(key: string): Promise<PaProgram[]> {
  // programoversigt_xml.php = dine programmer; programmer_xml.php = hele netværket (fallback)
  try {
    return parsePrograms(await fetchPartnerAds(`${PA_BASE}/programoversigt_xml.php?key=${encodeURIComponent(key)}`));
  } catch (e: any) {
    if (!e?.rateLimited) throw e;
    return parsePrograms(await fetchPartnerAds(`${PA_BASE}/programmer_xml.php?key=${encodeURIComponent(key)}`));
  }
}
