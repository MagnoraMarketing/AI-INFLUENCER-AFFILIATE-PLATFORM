import { describe, it, expect } from "vitest";
import { evaluateHfGuard, FREE_LABEL } from "@/lib/hf/guard";
import { parseSse } from "@/lib/hf/gradio";
import { splitForTts } from "@/lib/hf/service";
import { buildCues, buildAss } from "@/lib/video/ffmpeg";
import { redactString } from "@/lib/redact";

const base = {
  tokenPresent: true,
  account: { name: "freja", isPro: false, canPay: false },
  emergencyStop: false,
  runsLast24h: 0,
  maxRunsPerDay: 10,
  quotaWaitUntil: null,
  paidBudget: 0,
};

describe("Hugging Face gratis-vagt", () => {
  it("tillader gratis konto", () => {
    const d = evaluateHfGuard(base);
    expect(d.allowed).toBe(true);
    expect(d.label).toBe(FREE_LABEL);
  });
  it("blokerer konto der kan betale", () => {
    const d = evaluateHfGuard({ ...base, account: { name: "x", isPro: false, canPay: true } });
    expect(d.allowed).toBe(false);
    expect(d.parkStatus).toBe("BLOCKED");
  });
  it("blokerer uden token, ved nødstop og ved budget ≠ 0", () => {
    expect(evaluateHfGuard({ ...base, tokenPresent: false }).label).toContain("IKKE FORBUNDET");
    expect(evaluateHfGuard({ ...base, emergencyStop: true }).label).toContain("NØDSTOP");
    expect(evaluateHfGuard({ ...base, paidBudget: 5 }).allowed).toBe(false);
  });
  it("venter ved kvote-pause og dagligt loft", () => {
    const now = Date.now();
    const q = evaluateHfGuard({ ...base, quotaWaitUntil: new Date(now + 3600_000).toISOString(), now });
    expect(q.parkStatus).toBe("WAITING_FOR_FREE_GENERATION");
    expect(evaluateHfGuard({ ...base, quotaWaitUntil: new Date(now - 1000).toISOString(), now }).allowed).toBe(true);
    expect(evaluateHfGuard({ ...base, runsLast24h: 10 }).parkStatus).toBe("WAITING_FOR_FREE_GENERATION");
  });
});

describe("Gradio SSE", () => {
  it("læser complete og error", () => {
    expect(parseSse('event: generating\ndata: null\n\nevent: complete\ndata: [{"url":"https://x.hf.space/f"}]\n\n')).toMatchObject({ event: "complete" });
    expect(parseSse("event: error\ndata: null\n\n")).toMatchObject({ event: "error" });
  });
});

describe("Tekst og undertekster", () => {
  it("deler lang tekst ved sætninger under grænsen", () => {
    const t = "Hej med dig. ".repeat(60);
    const parts = splitForTts(t, 280);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(280);
    expect(parts.join(" ").replace(/\s+/g, " ").trim()).toBe(t.replace(/\s+/g, " ").trim());
  });
  it("laver ASS med tag og CTA inden for videoens længde", () => {
    const cues = buildCues("Annonce. Det her er en god gulvsæbe. Link i bio.", 10);
    expect(cues.length).toBeGreaterThan(1);
    expect(cues[cues.length - 1].end).toBeLessThanOrEqual(10.01);
    const ass = buildAss(cues, { tag: "AI-genereret · Annonce", duration: 10, cta: "Link i bio" });
    expect(ass).toContain("AI-genereret");
    expect(ass).toContain("[Events]");
  });
  it("viser prisen ved produktkortet", () => {
    const ass = buildAss(buildCues("Annonce. Fede leggings.", 6), { tag: "Annonce", duration: 6, price: "59,16 kr." });
    expect(ass).toMatch(/Dialogue: 2,[^\n]*Price,,0,0,0,,59,16 kr\./);
    expect(buildAss([], { tag: "Annonce", duration: 6 })).not.toContain(",Price,,");
  });
  it("skjuler HF-tokens i logs", () => {
    expect(redactString("token hf_abcdefghijklmnopqrstuvwxyz123")).not.toContain("hf_abcdefghij");
  });
});
