// FREE USAGE PROTECTION ENGINE
// Ingen generering uden verificeret gratis adgang. Ukendt = blokeret.

export type FreeAccess = "YES" | "NO" | "UNKNOWN";

export interface GuardInput {
  emergencyStop: boolean;
  generationEnabled: boolean;
  falKeyPresent: boolean;
  paidBudgetUsd: number;
  autoTopupDisabledConfirmed: boolean;
  endpoint: null | {
    endpoint_id: string;
    is_enabled: boolean;
    unit_price: number | null;
    unit?: string | null;
    currency: string | null;
    price_status: string;
    price_checked_at: Date | string | null;
    expected_units: number;
  };
  billing: { ok: true; balance: number; currency: string } | { ok: false; error: string };
  attestation: null | { amount_usd: number; expires_at: string | null; attested_at: string };
  freeSpentSinceAttestation: number;
  generationsToday: number;
  maxGenerationsPerDay: number;
  now?: Date;
  /** Hvor gammel prisen må være (timer). */
  maxPriceAgeHours?: number;
}

export interface GuardDecision {
  allowed: boolean;
  freeAccess: FreeAccess;
  /** Status som projektet/jobbet skal sættes i, hvis ikke tilladt. */
  parkStatus: "BLOCKED" | "WAITING_FOR_FREE_GENERATION" | null;
  label: string;
  reasons: string[];
  estimatedCostUsd: number | null;
  freeRemainingUsd: number | null;
  balanceUsd: number | null;
}

/** Enheder hvor vi kan beregne et sikkert estimat. Alt andet = ukendt pris. */
export const KNOWN_UNITS = ["seconds", "second", "minutes", "minute", "megapixels", "megapixel", "images", "image", "videos", "video", "requests", "request", "characters", "1k characters"];

export const NOT_VERIFIED = "BLOCKED – FREE ACCESS NOT VERIFIED";
const EPS = 0.005;

export function evaluateGuard(i: GuardInput): GuardDecision {
  const now = i.now ?? new Date();
  const reasons: string[] = [];
  const base = {
    estimatedCostUsd: null as number | null,
    freeRemainingUsd: null as number | null,
    balanceUsd: i.billing.ok ? i.billing.balance : null,
  };
  const block = (label: string, freeAccess: FreeAccess, parkStatus: GuardDecision["parkStatus"] = "BLOCKED"): GuardDecision => ({
    allowed: false,
    freeAccess,
    parkStatus,
    label,
    reasons,
    ...base,
  });

  if (i.emergencyStop) {
    reasons.push("Global nødstop er aktiveret.");
    return block("BLOCKED – EMERGENCY STOP", "UNKNOWN");
  }
  if (i.paidBudgetUsd !== 0) {
    reasons.push("Budgetspærre: betalt budget skal være 0.");
    return block("BLOCKED – BUDGET LOCK", "UNKNOWN");
  }
  if (!i.falKeyPresent) {
    reasons.push("FAL_KEY er ikke konfigureret.");
    return block(NOT_VERIFIED, "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }
  if (!i.endpoint) {
    reasons.push("Endpoint findes ikke på godkendt-listen.");
    return block("BLOCKED – ENDPOINT NOT ALLOWLISTED", "UNKNOWN");
  }
  if (!i.endpoint.is_enabled) {
    reasons.push(`Endpoint ${i.endpoint.endpoint_id} er ikke aktiveret.`);
    return block("BLOCKED – ENDPOINT DISABLED", "UNKNOWN");
  }
  const priceAgeH = i.endpoint.price_checked_at
    ? (now.getTime() - new Date(i.endpoint.price_checked_at).getTime()) / 3_600_000
    : Infinity;
  if (i.endpoint.price_status !== "KNOWN" || i.endpoint.unit_price === null || !isFinite(i.endpoint.unit_price)) {
    reasons.push("Endpointets pris er ukendt – afvist.");
    return block("BLOCKED – UNKNOWN PRICE", "UNKNOWN");
  }
  if (i.endpoint.unit !== undefined && !KNOWN_UNITS.includes(String(i.endpoint.unit ?? "").toLowerCase())) {
    reasons.push(`Prisenhed "${i.endpoint.unit}" kan ikke estimeres sikkert – afvist.`);
    return block("BLOCKED – UNKNOWN PRICE", "UNKNOWN");
  }
  if (priceAgeH > (i.maxPriceAgeHours ?? 24)) {
    reasons.push("Pristjek er for gammelt – nyt pristjek kræves.");
    return block("BLOCKED – PRICE CHECK STALE", "UNKNOWN");
  }
  if ((i.endpoint.currency ?? "").toUpperCase() !== "USD") {
    reasons.push(`Uventet valuta (${i.endpoint.currency}) – afvist.`);
    return block("BLOCKED – UNKNOWN PRICE", "UNKNOWN");
  }
  if (!(i.endpoint.expected_units > 0) || i.endpoint.unit_price < 0) {
    reasons.push("Forventet antal prisenheder er ikke sat – kan ikke estimere.");
    return block("BLOCKED – UNKNOWN PRICE", "UNKNOWN");
  }
  const est = i.endpoint.unit_price * i.endpoint.expected_units;
  base.estimatedCostUsd = Math.round(est * 10000) / 10000;

  if (i.generationsToday >= i.maxGenerationsPerDay) {
    reasons.push(`Dagligt loft nået (${i.generationsToday}/${i.maxGenerationsPerDay}).`);
    return block("WAITING – DAILY LIMIT", "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }

  // Endpoint der reelt koster 0
  if (i.endpoint.unit_price === 0) {
    if (!i.generationEnabled) {
      reasons.push("Generering er slået fra i indstillinger.");
      return block("BLOCKED – GENERATION DISABLED", "YES");
    }
    reasons.push("Endpointet har pris 0 USD.");
    return { allowed: true, freeAccess: "YES", parkStatus: null, label: "ALLOWED – FREE ENDPOINT", reasons, ...base };
  }

  // Betalt endpoint: kun tilladt hvis udgiften dækkes 100% af verificerede gratis credits.
  if (!i.billing.ok) {
    reasons.push(`Saldo kunne ikke hentes fra fal.ai (${i.billing.error}).`);
    return block(NOT_VERIFIED, "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }
  if (i.billing.currency.toUpperCase() !== "USD") {
    reasons.push("Ukendt saldo-valuta.");
    return block(NOT_VERIFIED, "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }
  if (!i.attestation) {
    reasons.push(
      "fal.ai's API skelner ikke mellem gratis og købte credits. Ingen godkendt registrering af gratis credits findes.",
    );
    return block(NOT_VERIFIED, "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }
  if (i.attestation.expires_at && new Date(i.attestation.expires_at) <= now) {
    reasons.push("De registrerede gratis credits er udløbet.");
    return block("BLOCKED – FREE CREDITS EXPIRED", "NO", "WAITING_FOR_FREE_GENERATION");
  }
  const freeRemaining = Math.max(0, i.attestation.amount_usd - i.freeSpentSinceAttestation);
  base.freeRemainingUsd = Math.round(freeRemaining * 10000) / 10000;

  if (i.billing.balance > freeRemaining + EPS) {
    reasons.push(
      `Saldo (${i.billing.balance.toFixed(2)} USD) er højere end de resterende gratis credits (${freeRemaining.toFixed(2)} USD). ` +
        "Der kan være købte credits på kontoen, som ville blive brugt – blokeret.",
    );
    return block(NOT_VERIFIED, "UNKNOWN", "WAITING_FOR_FREE_GENERATION");
  }
  if (est > freeRemaining + EPS || est > i.billing.balance + EPS) {
    reasons.push(`Ikke nok gratis credits: behov ${est.toFixed(3)} USD, tilbage ${Math.min(freeRemaining, i.billing.balance).toFixed(3)} USD.`);
    return block("BLOCKED – NO FREE CREDITS", "NO", "WAITING_FOR_FREE_GENERATION");
  }
  if (!i.autoTopupDisabledConfirmed) {
    reasons.push("Det er ikke bekræftet at auto top-up er slået fra i fal.ai.");
    return block("BLOCKED – AUTO TOP-UP NOT CONFIRMED OFF", "YES");
  }
  if (!i.generationEnabled) {
    reasons.push("Generering er slået fra i indstillinger.");
    return block("BLOCKED – GENERATION DISABLED", "YES");
  }
  reasons.push(`Dækket af gratis credits: ${est.toFixed(3)} af ${freeRemaining.toFixed(3)} USD.`);
  return { allowed: true, freeAccess: "YES", parkStatus: null, label: "ALLOWED – FREE CREDITS", reasons, ...base };
}
