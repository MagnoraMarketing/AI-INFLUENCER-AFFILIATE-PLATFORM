// Medielager i Postgres: filer gemmes i bidder (base64) så de virker med Neons HTTP-driver.
// Ingen ekstern lagertjeneste og ingen betaling. Store filer får en udløbsdato og ryddes op.
import { createHash } from "node:crypto";
import { one, query } from "../db";
import { appUrl } from "../env";
import { hmac, safeEqual } from "../crypto";

const CHUNK = 1024 * 1024; // 1 MB rå data pr. række

export interface MediaRef {
  id: number;
  url: string;
  size: number;
  mime: string;
}

export async function saveMedia(
  bytes: Uint8Array,
  opts: { kind: string; mime: string; projectId?: number | null; expiresInDays?: number | null },
): Promise<MediaRef> {
  if (bytes.byteLength > 150 * 1024 * 1024) throw new Error("Filen er for stor til databaselageret");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const chunks = Math.max(1, Math.ceil(bytes.byteLength / CHUNK));
  const expires = opts.expiresInDays ? new Date(Date.now() + opts.expiresInDays * 86400_000).toISOString() : null;
  const row = await one<{ id: number }>(
    `INSERT INTO media_files (kind, mime_type, size_bytes, chunks, sha256, video_project_id, expires_at)
     VALUES ($1,$2,$3,0,$4,$5,$6) RETURNING id`,
    [opts.kind, opts.mime, bytes.byteLength, sha, opts.projectId ?? null, expires],
  );
  const id = Number(row!.id);
  for (let i = 0; i < chunks; i++) {
    const part = Buffer.from(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)).toString("base64");
    await query("INSERT INTO media_chunks (media_id, idx, data) VALUES ($1,$2,$3)", [id, i, part]);
  }
  await query("UPDATE media_files SET chunks=$2 WHERE id=$1", [id, chunks]);
  return { id, url: mediaUrl(id), size: bytes.byteLength, mime: opts.mime };
}

export async function loadMedia(id: number): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const f = await one<any>("SELECT * FROM media_files WHERE id=$1", [id]);
  if (!f || Number(f.chunks) === 0) return null;
  const parts: Buffer[] = [];
  for (let i = 0; i < Number(f.chunks); i++) {
    const c = await one<{ data: string }>("SELECT data FROM media_chunks WHERE media_id=$1 AND idx=$2", [id, i]);
    if (!c) return null;
    parts.push(Buffer.from(c.data, "base64"));
  }
  return { bytes: new Uint8Array(Buffer.concat(parts)), mime: String(f.mime_type) };
}

export async function deleteMedia(id: number) {
  await query("DELETE FROM media_files WHERE id=$1", [id]);
}

/** Sletter udløbne filer (kaldes dagligt). */
export async function purgeExpiredMedia(): Promise<number> {
  const rows = await query<{ id: number }>("DELETE FROM media_files WHERE expires_at IS NOT NULL AND expires_at < now() RETURNING id");
  return rows.length;
}

export function mediaSig(id: number) {
  return hmac(`media:${id}`, "media").slice(0, 32);
}

export function verifyMediaSig(id: number, sig: string | null) {
  return !!sig && safeEqual(sig, mediaSig(id));
}

/** Signeret, ikke-gættelig URL (bruges af dashboard-afspilleren og af Hugging Face til at hente referencebilleder). */
export function mediaUrl(id: number, absolute = false) {
  const path = `/api/media/${id}?s=${mediaSig(id)}`;
  return absolute ? `${appUrl()}${path}` : path;
}

/** Find media-id i en intern media-URL. */
export function mediaIdFromUrl(url: string | null | undefined): number | null {
  const m = /\/api\/media\/(\d+)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}

/** Hent bytes fra en intern media-URL eller en ekstern https-URL. */
export async function fetchBytes(url: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const id = mediaIdFromUrl(url);
  if (id) {
    const m = await loadMedia(id);
    if (!m) throw new Error(`Mediefil ${id} findes ikke længere`);
    return m;
  }
  // Statiske filer fra appen selv (fx /avatars/kelly.jpg)
  if (/^\/[a-z0-9/_.-]+$/i.test(url) && !url.includes("..")) url = `${appUrl()}${url}`;
  if (!/^https:\/\//.test(url)) throw new Error("Kun https-URL'er understøttes");
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Kunne ikke hente ${url}: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > 50 * 1024 * 1024) throw new Error("Filen er for stor");
  return { bytes, mime: res.headers.get("content-type") ?? "application/octet-stream" };
}
