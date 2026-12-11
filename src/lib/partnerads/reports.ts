// Partner-Ads rapporter: klik (verificeret: klikoversigt_xml.php), saldo (saldo_xml.php),
// salg via konfigurerbar XML-URL eller CSV-import. Opfinder aldrig data.
import { fetchPartnerAds, findRecords, parseNumber, parseXml, } from "./xml";
import { PA_BASE } from "./programs";

export interface PaClick {
  programid: string;
  programnavn: string;
  clicked_at: Date | null;
  uid: string | null;
  uid2: string | null;
  sale: boolean;
}

function parseDkDate(d: string | null | undefined, t?: string | null): Date | null {
  if (!d) return null;
  const m = String(d).trim().match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})/);
  let iso: string;
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  } else if (/^\d{4}-\d{2}-\d{2}/.test(String(d))) iso = String(d).slice(0, 10);
  else return null;
  const time = t && /^\d{1,2}:\d{2}/.test(t) ? t.padStart(5, "0") : "12:00";
  // Partner-Ads tider er dansk tid; vi gemmer som Europe/Copenhagen (tilnærmet +01/+02 via Intl)
  const date = new Date(`${iso}T${time}:00Z`);
  const offsetMin = copenhagenOffsetMinutes(date);
  return new Date(date.getTime() - offsetMin * 60_000);
}

export function copenhagenOffsetMinutes(d: Date): number {
  const s = d.toLocaleString("en-US", { timeZone: "Europe/Copenhagen", timeZoneName: "shortOffset" });
  const m = s.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : 60;
}

export function parseClicks(xml: string): PaClick[] {
  return findRecords(parseXml(xml), ["klik"]).map((r: any) => ({
    programid: String(r.programid ?? ""),
    programnavn: String(r.programnavn ?? ""),
    clicked_at: parseDkDate(r.dato, r.tid),
    uid: r.uid ? String(r.uid) : null,
    uid2: r.uid2 ? String(r.uid2) : null,
    sale: /^ja$/i.test(String(r.salg ?? "")),
  }));
}

export async function fetchClicks(key: string): Promise<PaClick[]> {
  return parseClicks(await fetchPartnerAds(`${PA_BASE}/klikoversigt_xml.php?key=${encodeURIComponent(key)}`));
}

export async function fetchBalance(key: string): Promise<{ type: string; amount: number | null }[]> {
  const xml = await fetchPartnerAds(`${PA_BASE}/saldo_xml.php?key=${encodeURIComponent(key)}`);
  return findRecords(parseXml(xml), ["saldopost"]).map((r: any) => ({ type: String(r.type ?? ""), amount: parseNumber(r.beloeb) }));
}

export interface ParsedSale {
  external_id: string;
  program: string | null;
  sub_id: string | null;
  order_value: number | null;
  commission: number | null;
  status: string | null;
  converted_at: Date | null;
  raw: Record<string, unknown>;
}

const SALE_ALIASES = {
  id: ["ordrenr", "ordreid", "ordernumber", "orderid", "salgsid", "id", "transaktionsid", "transactionid", "ordre"],
  program: ["programnavn", "program", "forhandler", "merchant", "annoncoer", "annoncør", "shop"],
  sub: ["uid", "subid", "sub_id", "uid1", "reference"],
  value: ["omsaetning", "omsætning", "ordrebeloeb", "ordrebeløb", "ordervalue", "order_value", "beloeb", "beløb", "salgsbeloeb", "salgsbeløb"],
  commission: ["provision", "kommission", "commission", "indtjening", "earnings"],
  status: ["status", "godkendt", "state"],
  date: ["dato", "date", "salgsdato", "tidspunkt", "timestamp"],
  time: ["tid", "time", "klokkeslaet", "klokkeslæt"],
};

function pickField(rec: Record<string, any>, keys: string[]): string | null {
  const lower: Record<string, any> = {};
  for (const [k, v] of Object.entries(rec)) lower[k.toLowerCase().trim()] = v;
  for (const k of keys) if (lower[k] !== undefined && String(lower[k]).trim() !== "") return String(lower[k]).trim();
  return null;
}

export function normalizeSale(rec: Record<string, any>): ParsedSale | null {
  const id = pickField(rec, SALE_ALIASES.id);
  const commission = parseNumber(pickField(rec, SALE_ALIASES.commission));
  if (!id || commission === null) return null; // Ingen gæt: rækker uden ID eller kommission afvises
  return {
    external_id: id,
    program: pickField(rec, SALE_ALIASES.program),
    sub_id: pickField(rec, SALE_ALIASES.sub),
    order_value: parseNumber(pickField(rec, SALE_ALIASES.value)),
    commission,
    status: pickField(rec, SALE_ALIASES.status),
    converted_at: parseDkDate(pickField(rec, SALE_ALIASES.date), pickField(rec, SALE_ALIASES.time)),
    raw: rec,
  };
}

export function parseSalesXml(xml: string): ParsedSale[] {
  const recs = findRecords(parseXml(xml), ["salg", "sale", "ordre", "transaktion", "transaction", "row"]);
  return recs.map(normalizeSale).filter((x): x is ParsedSale => !!x);
}

/** Minimal CSV-parser (håndterer ; eller , og citationstegn). */
export function parseCsv(text: string): Record<string, string>[] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"' && clean[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!nonEmpty.length) return [];
  const header = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export function parseSalesCsv(text: string): ParsedSale[] {
  return parseCsv(text).map(normalizeSale).filter((x): x is ParsedSale => !!x);
}
