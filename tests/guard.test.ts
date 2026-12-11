import { describe, it, expect } from "vitest";
import { evaluateGuard, GuardInput, NOT_VERIFIED } from "@/lib/fal/guard";

const now = new Date("2026-12-11T10:00:00Z");
const base = (): GuardInput => ({
  emergencyStop: false,
  generationEnabled: true,
  falKeyPresent: true,
  paidBudgetUsd: 0,
  autoTopupDisabledConfirmed: true,
  endpoint: {
    endpoint_id: "fal-ai/kling-video/v2.1/standard/image-to-video",
    is_enabled: true,
    unit_price: 0.056,
    unit: "seconds",
    currency: "USD",
    price_status: "KNOWN",
    price_checked_at: new Date(now.getTime() - 3600_000),
    expected_units: 5,
  },
  billing: { ok: true, balance: 10, currency: "USD" },
  attestation: { amount_usd: 10, expires_at: null, attested_at: "2026-12-01T00:00:00Z" },
  freeSpentSinceAttestation: 0,
  generationsToday: 0,
  maxGenerationsPerDay: 2,
  now,
});

describe("Free Usage Protection Engine", () => {
  it("tillader kun når alt er verificeret gratis", () => {
    const d = evaluateGuard(base());
    expect(d.allowed).toBe(true);
    expect(d.freeAccess).toBe("YES");
    expect(d.estimatedCostUsd).toBeCloseTo(0.28);
  });
  it("blokerer uden saldo-adgang: BLOCKED – FREE ACCESS NOT VERIFIED", () => {
    const d = evaluateGuard({ ...base(), billing: { ok: false, error: "403" } });
    expect(d.allowed).toBe(false);
    expect(d.label).toBe(NOT_VERIFIED);
    expect(d.parkStatus).toBe("WAITING_FOR_FREE_GENERATION");
  });
  it("blokerer uden registrering af gratis credits", () => {
    const d = evaluateGuard({ ...base(), attestation: null });
    expect(d.allowed).toBe(false);
    expect(d.label).toBe(NOT_VERIFIED);
    expect(d.freeAccess).toBe("UNKNOWN");
  });
  it("blokerer når saldo > gratis rest (købte credits kan blive brugt)", () => {
    const d = evaluateGuard({ ...base(), billing: { ok: true, balance: 25, currency: "USD" } });
    expect(d.allowed).toBe(false);
    expect(d.label).toBe(NOT_VERIFIED);
  });
  it("blokerer når gratis credits er brugt op", () => {
    const d = evaluateGuard({ ...base(), freeSpentSinceAttestation: 9.9, billing: { ok: true, balance: 0.1, currency: "USD" } });
    expect(d.allowed).toBe(false);
    expect(d.freeAccess).toBe("NO");
  });
  it("blokerer ukendt pris og ukendt enhed", () => {
    expect(evaluateGuard({ ...base(), endpoint: { ...base().endpoint!, unit_price: null, price_status: "UNKNOWN" } }).label).toBe("BLOCKED – UNKNOWN PRICE");
    expect(evaluateGuard({ ...base(), endpoint: { ...base().endpoint!, unit: "1m tokens" } }).label).toBe("BLOCKED – UNKNOWN PRICE");
    expect(evaluateGuard({ ...base(), endpoint: { ...base().endpoint!, expected_units: 0 } }).allowed).toBe(false);
  });
  it("blokerer gammel pris, deaktiveret endpoint, nødstop, budget og dagligt loft", () => {
    expect(evaluateGuard({ ...base(), endpoint: { ...base().endpoint!, price_checked_at: new Date(now.getTime() - 48 * 3600_000) } }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), endpoint: { ...base().endpoint!, is_enabled: false } }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), endpoint: null }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), emergencyStop: true }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), paidBudgetUsd: 5 }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), generationsToday: 2 }).parkStatus).toBe("WAITING_FOR_FREE_GENERATION");
  });
  it("kræver bekræftet slået-fra auto top-up og aktiveret generering", () => {
    expect(evaluateGuard({ ...base(), autoTopupDisabledConfirmed: false }).allowed).toBe(false);
    expect(evaluateGuard({ ...base(), generationEnabled: false }).allowed).toBe(false);
  });
  it("blokerer udløbne credits og manglende nøgle", () => {
    expect(evaluateGuard({ ...base(), attestation: { amount_usd: 10, expires_at: "2026-12-10T00:00:00Z", attested_at: "2026-12-01T00:00:00Z" } }).freeAccess).toBe("NO");
    expect(evaluateGuard({ ...base(), falKeyPresent: false }).allowed).toBe(false);
  });
});
