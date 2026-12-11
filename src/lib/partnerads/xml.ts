import { XMLParser } from "fast-xml-parser";

/** Henter Partner-Ads-data (ISO-8859-1) og dekoder korrekt. Respekterer deres rate-limit. */
export async function fetchPartnerAds(url: string, timeoutMs = 50_000): Promise<string> {
  const u = new URL(url);
  if (u.protocol !== "https:") {
    throw new Error("Kun https-URL'er er tilladt");
  }
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  const buf = new Uint8Array(await res.arrayBuffer());
  const head = new TextDecoder("latin1").decode(buf.slice(0, 200));
  const enc = /encoding=["']utf-8["']/i.test(head) ? "utf-8" : /encoding=["']iso-8859-1["']/i.test(head) ? "latin1" : "utf-8";
  const text = new TextDecoder(enc).decode(buf);
  if (!res.ok) throw new Error(`Partner-Ads HTTP ${res.status}: ${text.slice(0, 120)}`);
  if (/should not be retrieved so frequently/i.test(text)) {
    const e = new Error("Partner-Ads rate-limit: data hentes for ofte – prøver igen senere");
    (e as any).rateLimited = true;
    throw e;
  }
  if (/^Fejl:/i.test(text.trim())) throw new Error(`Partner-Ads: ${text.trim().slice(0, 200)}`);
  return text;
}

export function parseXml(text: string): any {
  const parser = new XMLParser({
    ignoreAttributes: true,
    trimValues: true,
    parseTagValue: false,
    processEntities: true,
    htmlEntities: true,
  });
  return parser.parse(text);
}

/** Dansk talformat "1.234,50" → 1234.5. Accepterer også "1234.50". */
export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/\s|kr\.?|dkk/gi, "");
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return isFinite(n) ? n : null;
}

/** Finder første array af "rækker" i et parsed XML-dokument. */
export function findRecords(doc: any, preferred: string[]): any[] {
  const asArr = (x: any) => (Array.isArray(x) ? x : x ? [x] : []);
  const visit = (node: any, depth: number): any[] | null => {
    if (!node || typeof node !== "object" || depth > 4) return null;
    for (const k of preferred) if (k in node) return asArr(node[k]);
    for (const v of Object.values(node)) {
      const r = visit(v, depth + 1);
      if (r) return r;
    }
    return null;
  };
  return visit(doc, 0) ?? [];
}
