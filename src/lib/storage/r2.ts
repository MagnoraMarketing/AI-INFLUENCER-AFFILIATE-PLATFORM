// Cloudflare R2 (S3-kompatibel) – medielagring. Valgfri: uden R2 bruges kilde-URL'er.
import { AwsClient } from "aws4fetch";
import { env } from "../env";

export function r2Configured(): boolean {
  return !!(env("R2_ACCOUNT_ID") && env("R2_ACCESS_KEY_ID") && env("R2_SECRET_ACCESS_KEY") && env("R2_BUCKET") && env("R2_PUBLIC_URL"));
}

function client() {
  return new AwsClient({
    accessKeyId: env("R2_ACCESS_KEY_ID")!,
    secretAccessKey: env("R2_SECRET_ACCESS_KEY")!,
    service: "s3",
    region: "auto",
  });
}

export async function putObject(key: string, body: ArrayBuffer | Uint8Array, contentType: string): Promise<{ url: string; key: string }> {
  if (!r2Configured()) throw new Error("R2 er ikke konfigureret");
  const safeKey = key.replace(/[^a-zA-Z0-9/._-]/g, "_");
  const endpoint = `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${env("R2_BUCKET")}/${safeKey}`;
  const res = await client().fetch(endpoint, {
    method: "PUT",
    body: body as any,
    headers: { "Content-Type": contentType },
  });
  if (!res.ok) throw new Error(`R2 upload fejlede: ${res.status}`);
  return { url: `${env("R2_PUBLIC_URL")!.replace(/\/$/, "")}/${safeKey}`, key: safeKey };
}

/** Kopiér en fjern fil (fx fal.ai output) til R2. Returnerer original URL hvis R2 ikke er sat op. */
export async function mirrorToR2(sourceUrl: string, key: string, contentType: string): Promise<{ url: string; key: string | null; size: number | null }> {
  if (!r2Configured()) return { url: sourceUrl, key: null, size: null };
  const res = await fetch(sourceUrl, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Kunne ikke hente medie: ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > 250 * 1024 * 1024) throw new Error("Filen er for stor");
  const put = await putObject(key, buf, contentType);
  return { ...put, size: buf.byteLength };
}
