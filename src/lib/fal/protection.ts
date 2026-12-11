import { query, one } from "../db";
import { env } from "../env";
import { getSettings } from "../settings";
import { evaluateGuard, GuardDecision, GuardInput } from "./guard";
import { getBilling, getPricing } from "./client";
import { errMsg, log } from "../logger";

export async function logUsage(e: {
  endpoint_id?: string | null;
  video_generation_id?: number | null;
  action: string;
  allowed?: boolean | null;
  reason?: string | null;
  estimated_cost_usd?: number | null;
  balance_before?: number | null;
  details?: unknown;
}) {
  await query(
    `INSERT INTO fal_usage_logs (endpoint_id, video_generation_id, action, allowed, reason, estimated_cost_usd, balance_before, details)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      e.endpoint_id ?? null,
      e.video_generation_id ?? null,
      e.action,
      e.allowed ?? null,
      e.reason ?? null,
      e.estimated_cost_usd ?? null,
      e.balance_before ?? null,
      JSON.stringify(e.details ?? null),
    ],
  );
}

/** Henter aktuelle priser for alle registrerede endpoints. */
export async function refreshPrices(): Promise<{ updated: number; errors: string[] }> {
  const eps = await query<{ endpoint_id: string }>("SELECT endpoint_id FROM fal_endpoints");
  const errors: string[] = [];
  if (!env("FAL_KEY") || !eps.length) return { updated: 0, errors: ["FAL_KEY mangler eller ingen endpoints"] };
  let updated = 0;
  for (let i = 0; i < eps.length; i += 50) {
    const chunk = eps.slice(i, i + 50).map((e) => e.endpoint_id);
    try {
      const prices = await getPricing(chunk);
      const found = new Set(prices.map((p) => p.endpoint_id));
      for (const p of prices) {
        const valid = isFinite(p.unit_price) && p.unit_price >= 0 && !!p.currency;
        await query(
          `UPDATE fal_endpoints SET unit_price=$2, unit=$3, currency=$4, price_checked_at=now(), price_status=$5 WHERE endpoint_id=$1`,
          [p.endpoint_id, valid ? p.unit_price : null, p.unit, p.currency, valid ? "KNOWN" : "UNKNOWN"],
        );
        await logUsage({ endpoint_id: p.endpoint_id, action: "PRICE_CHECK", details: p });
        updated++;
      }
      for (const id of chunk.filter((c) => !found.has(c))) {
        await query(
          `UPDATE fal_endpoints SET unit_price=NULL, price_status='UNKNOWN', price_checked_at=now() WHERE endpoint_id=$1`,
          [id],
        );
        await logUsage({ endpoint_id: id, action: "PRICE_CHECK", reason: "Ingen pris returneret – markeret UKENDT" });
      }
    } catch (e) {
      errors.push(errMsg(e));
      for (const id of chunk) {
        await query(`UPDATE fal_endpoints SET price_status='ERROR', price_checked_at=now() WHERE endpoint_id=$1`, [id]);
      }
      await logUsage({ action: "ERROR", reason: `Pristjek fejlede: ${errMsg(e)}` });
    }
  }
  return { updated, errors };
}

async function fetchBillingSafe(): Promise<GuardInput["billing"]> {
  if (!env("FAL_KEY")) return { ok: false, error: "FAL_KEY mangler" };
  try {
    const b = await getBilling();
    await logUsage({ action: "BALANCE_CHECK", balance_before: b.current_balance, details: { currency: b.currency } });
    return { ok: true, balance: b.current_balance, currency: b.currency };
  } catch (e) {
    await logUsage({ action: "BALANCE_CHECK", reason: errMsg(e), allowed: false });
    return { ok: false, error: errMsg(e) };
  }
}

/** Beregner forbrug af gratis credits siden attestering (konservativt: alt indsendt tæller). */
export async function freeSpentSince(attestedAt: string | null): Promise<number> {
  const row = await one<{ s: string | null }>(
    `SELECT COALESCE(SUM(estimated_cost_usd),0) AS s FROM video_generations
     WHERE submitted_at IS NOT NULL
       AND ($1::timestamptz IS NULL OR submitted_at >= $1::timestamptz)
       AND (status IN ('PROCESSING','COMPLETED') OR (status = 'FAILED' AND output IS NOT NULL))`,
    [attestedAt],
  );
  return Number(row?.s ?? 0);
}

export async function generationsToday(): Promise<number> {
  const row = await one<{ c: string }>(
    `SELECT count(*) AS c FROM video_generations
     WHERE submitted_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Copenhagen') AT TIME ZONE 'Europe/Copenhagen'`,
  );
  return Number(row?.c ?? 0);
}

/** Fuld kontrol af gratis adgang for ét endpoint. Logger og gemmer snapshot. */
export async function checkFreeAccess(endpointId: string, opts: { snapshot?: boolean } = {}): Promise<GuardDecision> {
  const s = await getSettings();
  const endpoint = await one<any>("SELECT * FROM fal_endpoints WHERE endpoint_id=$1", [endpointId]);
  const billing = await fetchBillingSafe();
  const att = s.fal_free_credit_attestation;
  const spent = await freeSpentSince(att?.attested_at ?? null);
  const decision = evaluateGuard({
    emergencyStop: s.emergency_stop,
    generationEnabled: s.fal_generation_enabled,
    falKeyPresent: !!env("FAL_KEY"),
    paidBudgetUsd: Number(s.paid_budget_usd),
    autoTopupDisabledConfirmed: s.fal_auto_topup_disabled_confirmed,
    endpoint: endpoint
      ? {
          endpoint_id: endpoint.endpoint_id,
          is_enabled: endpoint.is_enabled,
          unit_price: endpoint.unit_price === null ? null : Number(endpoint.unit_price),
          unit: endpoint.unit ?? null,
          currency: endpoint.currency,
          price_status: endpoint.price_status,
          price_checked_at: endpoint.price_checked_at,
          expected_units: Number(endpoint.expected_units ?? 1),
        }
      : null,
    billing,
    attestation: att,
    freeSpentSinceAttestation: spent,
    generationsToday: await generationsToday(),
    maxGenerationsPerDay: Number(s.fal_max_generations_per_day),
  });
  if (opts.snapshot !== false) {
    await query(
      `INSERT INTO free_credit_snapshots (source, api_balance, currency, attested_free_total, attested_free_expires_at,
         free_spent_ledger, free_remaining, free_access, reason, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        att ? "manual_attestation" : "api",
        billing.ok ? billing.balance : null,
        billing.ok ? billing.currency : null,
        att?.amount_usd ?? null,
        att?.expires_at ?? null,
        spent,
        decision.freeRemainingUsd,
        decision.freeAccess,
        decision.reasons.join(" "),
        JSON.stringify({ label: decision.label, endpoint: endpointId }),
      ],
    );
  }
  if (!decision.allowed) {
    await log("info", "free-usage-guard", `${decision.label} (${endpointId})`, { reasons: decision.reasons });
  }
  return decision;
}
