import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { hmac, safeEqual } from "@/lib/crypto";
import { enqueue } from "@/lib/jobs/engine";
import { runJobs } from "@/lib/jobs/runner";
import { log } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * fal.ai webhook. Vi stoler IKKE på payloaden: URL'en bærer en HMAC-signatur og et engangs-token
 * pr. generering, og resultatet hentes bagefter direkte fra fal med vores egen nøgle.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const gid = Number(url.searchParams.get("gid"));
  const t = url.searchParams.get("t") ?? "";
  const s = url.searchParams.get("s") ?? "";
  if (!gid || !t || !s) return NextResponse.json({ error: "bad request" }, { status: 400 });
  let expected = "";
  try {
    expected = hmac(`${gid}:${t}`, "fal-webhook");
  } catch {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }
  if (!safeEqual(s, expected)) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  const gen = await one<any>("SELECT id, webhook_token, status FROM video_generations WHERE id=$1", [gid]);
  if (!gen || !gen.webhook_token || !safeEqual(gen.webhook_token, t)) return NextResponse.json({ error: "unknown" }, { status: 404 });
  await req.text().catch(() => ""); // payload ignoreres
  if (gen.status === "PROCESSING") {
    await enqueue("video.finalize", { generationId: gid }, { idempotencyKey: `finalize:${gid}`, maxAttempts: 5 });
    await log("info", "fal-webhook", `Webhook modtaget for generering ${gid}`);
    await runJobs({ types: ["video.finalize", "video.compose"], budgetMs: 45_000, maxJobs: 3 });
  }
  return NextResponse.json({ ok: true });
}
