// fal.ai REST-klient (kun server-side). Kalder ALDRIG betalings-/top-up-endpoints.
import { env } from "../env";

const PLATFORM = "https://api.fal.ai/v1";
const QUEUE = "https://queue.fal.run";

/** Whitelist af fal-hosts systemet må kalde. Billing-skrivning findes ikke her. */
const ALLOWED_PATHS = [/^https:\/\/api\.fal\.ai\/v1\/models\/pricing/, /^https:\/\/api\.fal\.ai\/v1\/account\/billing\?expand=credits$/, /^https:\/\/queue\.fal\.run\//];

function authHeader(admin = false): Record<string, string> {
  // Saldo kræver en ADMIN-scoped nøgle. FAL_ADMIN_KEY bruges KUN til læsning af saldo.
  const key = admin ? env("FAL_ADMIN_KEY") ?? env("FAL_KEY") : env("FAL_KEY");
  if (!key) throw new Error("FAL_KEY er ikke sat");
  return { Authorization: `Key ${key}` };
}

async function falFetch(url: string, init: RequestInit = {}, admin = false): Promise<any> {
  if (!ALLOWED_PATHS.some((re) => re.test(url))) throw new Error(`fal-kald til ikke-godkendt URL blokeret`);
  const method = (init.method ?? "GET").toUpperCase();
  if (url.startsWith(PLATFORM) && method !== "GET") throw new Error("Kun læsning er tilladt mod fal Platform API");
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers as any), ...authHeader(admin), Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  if (!res.ok) {
    const detail = body?.detail ?? body?.error?.message ?? body?.message ?? res.statusText;
    const err = new Error(`fal ${res.status}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
    (err as any).status = res.status;
    throw err;
  }
  return body;
}

export interface FalPrice {
  endpoint_id: string;
  unit_price: number;
  unit: string;
  currency: string;
}

export async function getPricing(endpointIds: string[]): Promise<FalPrice[]> {
  if (!endpointIds.length) return [];
  const qs = endpointIds.map((id) => `endpoint_id=${encodeURIComponent(id)}`).join("&");
  const body = await falFetch(`${PLATFORM}/models/pricing?${qs}`);
  const prices: any[] = body?.prices ?? [];
  return prices
    .filter((p) => p && typeof p.endpoint_id === "string")
    .map((p) => ({
      endpoint_id: p.endpoint_id,
      unit_price: Number(p.unit_price),
      unit: String(p.unit ?? ""),
      currency: String(p.currency ?? ""),
    }));
}

export interface FalBilling {
  username?: string;
  current_balance: number;
  currency: string;
  raw: any;
}

export async function getBilling(): Promise<FalBilling> {
  const body = await falFetch(`${PLATFORM}/account/billing?expand=credits`, {}, true);
  const bal = body?.credits?.current_balance;
  if (typeof bal !== "number" || !isFinite(bal)) throw new Error("fal billing-svar indeholdt ingen gyldig saldo");
  return { username: body?.username, current_balance: bal, currency: String(body?.credits?.currency ?? ""), raw: body };
}

export interface FalSubmitResult {
  request_id: string;
  status_url?: string;
  response_url?: string;
  cancel_url?: string;
}

export async function submitToQueue(endpointId: string, input: unknown, webhookUrl?: string): Promise<FalSubmitResult> {
  if (!/^[a-z0-9-]+\/[a-z0-9._/-]+$/i.test(endpointId)) throw new Error("Ugyldigt endpoint-id");
  const url = `${QUEUE}/${endpointId}${webhookUrl ? `?fal_webhook=${encodeURIComponent(webhookUrl)}` : ""}`;
  const body = await falFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!body?.request_id) throw new Error("fal returnerede intet request_id");
  return body;
}

function queueBase(endpointId: string) {
  // Status/result bruger app-id (de to første segmenter).
  const [owner, app] = endpointId.split("/");
  return `${QUEUE}/${owner}/${app}`;
}

export async function getQueueStatus(endpointId: string, requestId: string, statusUrl?: string) {
  const url = statusUrl && statusUrl.startsWith(QUEUE) ? statusUrl : `${queueBase(endpointId)}/requests/${requestId}/status`;
  return falFetch(url);
}

export async function getQueueResult(endpointId: string, requestId: string, responseUrl?: string) {
  const url = responseUrl && responseUrl.startsWith(QUEUE) ? responseUrl : `${queueBase(endpointId)}/requests/${requestId}`;
  return falFetch(url);
}

/** Finder video-URL i fal-output uanset modelformat. */
export function extractVideoUrl(output: any): string | null {
  if (!output) return null;
  if (typeof output?.video?.url === "string") return output.video.url;
  if (Array.isArray(output?.videos) && output.videos[0]?.url) return output.videos[0].url;
  if (typeof output?.url === "string" && /\.(mp4|mov|webm)(\?|$)/i.test(output.url)) return output.url;
  return null;
}
