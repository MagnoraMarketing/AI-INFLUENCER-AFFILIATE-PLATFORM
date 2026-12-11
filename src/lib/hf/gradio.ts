// Minimal Gradio-klient til Hugging Face Spaces (ZeroGPU) over ren HTTP.
// Bruges server-side fra Vercel Functions: upload → call → læs SSE-resultat → hent fil.
// Ingen betaling er mulig herfra: en gratis HF-konto kan ikke købe ekstra ZeroGPU-tid.

export class HfQuotaError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "HfQuotaError";
  }
}

export interface GradioFile {
  path: string;
  url?: string;
  orig_name?: string;
  mime_type?: string | null;
  meta: { _type: "gradio.FileData" };
}

function assertSpaceUrl(base: string) {
  const u = new URL(base);
  if (u.protocol !== "https:" || !u.hostname.endsWith(".hf.space")) throw new Error(`Ugyldig Space-URL: ${base}`);
  return u.origin;
}

function headers(token: string | null, extra: Record<string, string> = {}) {
  return token ? { Authorization: `Bearer ${token}`, ...extra } : extra;
}

export function fileData(path: string, name?: string): GradioFile {
  return { path, ...(name ? { orig_name: name } : {}), meta: { _type: "gradio.FileData" } };
}

/** Uploader bytes til Space'ets midlertidige lager og returnerer en FileData-reference. */
export async function uploadToSpace(space: string, token: string | null, bytes: Uint8Array, filename: string, mime: string): Promise<GradioFile> {
  const origin = assertSpaceUrl(space);
  const form = new FormData();
  form.append("files", new Blob([bytes as BlobPart], { type: mime }), filename);
  const res = await fetch(`${origin}/gradio_api/upload`, { method: "POST", headers: headers(token), body: form, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Upload til ${origin} fejlede: ${res.status}`);
  const paths = (await res.json()) as string[];
  if (!paths?.[0]) throw new Error("Upload returnerede ingen sti");
  return fileData(paths[0], filename);
}

function looksLikeQuota(text: string) {
  return /quota|runs limit|exceeded|ZeroGPU|GPU task aborted|rate limit/i.test(text);
}

/** Parser en Gradio SSE-strøm og returnerer data fra "complete"-eventet. */
export function parseSse(body: string): { event: string; data: any } | null {
  let last: { event: string; data: any } | null = null;
  for (const block of body.split(/\n\n+/)) {
    const ev = /^event:\s*(.+)$/m.exec(block)?.[1]?.trim();
    const raw = /^data:\s*(.*)$/m.exec(block)?.[1] ?? "null";
    if (!ev) continue;
    let data: any = raw;
    try {
      data = JSON.parse(raw);
    } catch {}
    if (ev === "complete" || ev === "error") return { event: ev, data };
    last = { event: ev, data };
  }
  return last;
}

/**
 * Kalder et navngivet Gradio-endpoint og venter på resultatet.
 * Kaster HfQuotaError når den gratis kvote er brugt (så jobbet kan vente til i morgen).
 */
export async function callSpace(space: string, token: string | null, apiName: string, data: unknown[], timeoutMs = 240_000): Promise<any[]> {
  const origin = assertSpaceUrl(space);
  const name = apiName.replace(/^\//, "");
  const start = await fetch(`${origin}/gradio_api/call/${name}`, {
    method: "POST",
    headers: headers(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(30_000),
  });
  const startText = await start.text();
  if (!start.ok) {
    if (start.status === 429 || looksLikeQuota(startText)) throw new HfQuotaError(`Hugging Face-kvote: ${startText.slice(0, 200)}`);
    throw new Error(`Space ${origin} svarede ${start.status}: ${startText.slice(0, 200)}`);
  }
  const eventId = JSON.parse(startText)?.event_id;
  if (!eventId) throw new Error("Space returnerede intet event_id");
  const res = await fetch(`${origin}/gradio_api/call/${name}/${eventId}`, { headers: headers(token), signal: AbortSignal.timeout(timeoutMs) });
  const body = await res.text();
  const parsed = parseSse(body);
  if (!parsed) throw new Error("Tomt svar fra Space");
  if (parsed.event === "error") {
    const msg = typeof parsed.data === "string" ? parsed.data : JSON.stringify(parsed.data);
    // Gradio skjuler ofte årsagen (data: null). Ved ZeroGPU er det i praksis næsten altid kvoten.
    if (parsed.data === null || looksLikeQuota(msg)) throw new HfQuotaError(`Hugging Face afviste kaldet (sandsynligvis dagens gratis GPU-kvote): ${msg}`);
    throw new Error(`Space-fejl: ${msg.slice(0, 300)}`);
  }
  if (!Array.isArray(parsed.data)) throw new Error("Uventet svarformat fra Space");
  return parsed.data;
}

/** Henter en outputfil fra Space'et. */
export async function downloadFromSpace(space: string, token: string | null, file: { url?: string; path?: string }): Promise<Uint8Array> {
  const origin = assertSpaceUrl(space);
  const url = file.url ?? `${origin}/gradio_api/file=${file.path}`;
  if (new URL(url).origin !== origin) throw new Error("Fil-URL peger uden for Space'et");
  const res = await fetch(url, { headers: headers(token), signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`Kunne ikke hente fil fra Space: ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > 200 * 1024 * 1024) throw new Error("Filen er for stor");
  return buf;
}

/** Konto-info: bruges til at sikre at kontoen er gratis (kan ikke betale for ekstra GPU-tid). */
export async function whoami(token: string): Promise<{ name: string; isPro: boolean; canPay: boolean }> {
  const res = await fetch("https://huggingface.co/api/whoami-v2", { headers: headers(token), cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (res.status === 401) throw new Error("Hugging Face-token er ugyldigt");
  if (!res.ok) throw new Error(`Hugging Face svarede ${res.status}`);
  const j: any = await res.json();
  return { name: String(j.name ?? "?"), isPro: !!j.isPro, canPay: !!j.canPay };
}
