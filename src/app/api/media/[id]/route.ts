import { loadMedia, verifyMediaSig } from "@/lib/media/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Leverer en gemt mediefil. Kræver signatur (?s=) – URL'en kan ikke gættes. Understøtter Range (video-afspilning). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = Number(raw);
  const sig = new URL(req.url).searchParams.get("s");
  if (!Number.isInteger(id) || !verifyMediaSig(id, sig)) return new Response("Ikke fundet", { status: 404 });
  const m = await loadMedia(id);
  if (!m) return new Response("Ikke fundet", { status: 404 });
  const total = m.bytes.byteLength;
  const base = { "Content-Type": m.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" };
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : total - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : total - 1;
    start = Math.max(0, start);
    end = Math.min(total - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    return new Response(Buffer.from(m.bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { ...base, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(Buffer.from(m.bytes), { headers: { ...base, "Content-Length": String(total) } });
}
