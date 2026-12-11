import { describe, it, expect } from "vitest";
import { generateScript } from "@/lib/content/script";
import { DEFAULT_PERSONA } from "@/lib/content/persona";
import { buildSrt } from "@/lib/content/subtitles";
import { rankProduct } from "@/lib/products/ranking";
import { cphToUtc } from "@/lib/time";
import { redact, redactString } from "@/lib/redact";

const product = { id: 7, name: "Basic Clean Gulvsæbe 1L", brand: "Basic Clean", merchant: "Basic Clean", price: 89, old_price: 119, category: "Bolig, Have og Interiør", description: "Mild gulvsæbe til trægulve. Dufter friskt af citrus og er svanemærket. Kan bruges på lakerede og olierede gulve." };

describe("Dansk manuskript", () => {
  it("er deterministisk, markeret som annonce og påstår ikke test", () => {
    const a = generateScript(product, DEFAULT_PERSONA, { variant: 1, slotIso: "x" });
    const b = generateScript(product, DEFAULT_PERSONA, { variant: 1, slotIso: "x" });
    expect(a.full_text).toBe(b.full_text);
    expect(a.full_text.startsWith("Annonce.")).toBe(true);
    expect(a.full_text).not.toMatch(/jeg har (selv )?(testet|brugt|prøvet) (den|det|produktet)(?! ikke)/i);
    expect(a.hashtags).toContain("#annonce");
    expect(a.hashtags).toContain("#aigenereret");
    expect(a.video_prompt).toContain("9:16");
    expect(a.subtitles_srt).toContain("-->");
    expect(a.cta).toMatch(/bio/);
  });
  it("varierer hooks på tværs af varianter", () => {
    const hooks = new Set(Array.from({ length: 12 }, (_, i) => generateScript(product, DEFAULT_PERSONA, { variant: i }).hook_style));
    expect(hooks.size).toBeGreaterThan(2);
  });
  it("lead-produkt uden pris virker", () => {
    const s = generateScript({ id: "x", name: "Gratis opmåling af gardiner", merchant: "Gardinbus.nu", description: "Book en gratis og uforpligtende konsultation." }, DEFAULT_PERSONA);
    expect(s.full_text).not.toMatch(/kroner/);
  });
  it("SRT-tidskoder er stigende", () => {
    const srt = buildSrt("Dette er en test. Med flere sætninger her. Og endnu en lidt længere sætning til sidst.");
    const times = [...srt.matchAll(/(\d\d:\d\d:\d\d,\d{3}) -->/g)].map((m) => m[1]);
    expect([...times].sort()).toEqual(times);
  });
});

describe("Product intelligence", () => {
  const base = { price: 400, in_stock: true, category: "hudpleje", name: "Serum", description: null, image_url: "x", commission_pct: 10, commission_is_estimate: false, default_commission_pct: 8, hist_clicks: 0, hist_conversions: 0, hist_commission: 0, merchant_clicks: 0, merchant_conversions: 0, same_category_recent_videos: 0, product_recent_videos: 0, production_cost_dkk: 0 };
  it("udelukker ikke-på-lager og markerer faktiske vs estimater", () => {
    expect(rankProduct({ ...base, in_stock: false }).score).toBe(0);
    const r = rankProduct(base);
    expect(r.breakdown.commission_pct.source).toBe("actual");
    expect(r.breakdown.conversion_rate.source).toBe("estimate");
    expect(r.expected_earnings).toBeGreaterThan(0);
  });
  it("bruger faktisk konverteringsrate når der er nok historik", () => {
    const r = rankProduct({ ...base, hist_clicks: 100, hist_conversions: 5, hist_commission: 200 });
    expect(r.breakdown.conversion_rate.source).toBe("actual");
    expect(r.breakdown.conversion_rate.value).toBe(0.05);
  });
  it("lead-programmer rangeres på fast beløb", () => {
    const r = rankProduct({ ...base, price: null, commission_pct: null, commission_fixed: 750, is_service: true, category: "Bolig" });
    expect(r.score).toBeGreaterThan(0);
    expect(r.breakdown.commission_fixed.value).toBe(750);
  });
});

describe("Tid og sikkerhed", () => {
  it("09:00 København håndterer vinter- og sommertid", () => {
    expect(cphToUtc("2026-12-11", "09:00").toISOString()).toBe("2026-12-11T08:00:00.000Z");
    expect(cphToUtc("2026-07-01", "09:00").toISOString()).toBe("2026-07-01T07:00:00.000Z");
  });
  it("redigerer nøgler ud af logs", () => {
    expect(redactString("key fal_sk_abc:def and Bearer abc.def")).not.toMatch(/fal_sk_abc|abc\.def/);
    expect(JSON.stringify(redact({ access_token: "x", nested: { FAL_KEY: "y" }, ok: true }))).not.toMatch(/"x"|"y"/);
  });
});
