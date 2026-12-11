import { NextResponse } from "next/server";
import { one, query } from "@/lib/db";
import { hmac } from "@/lib/crypto";

export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|preview|facebookexternalhit|slurp|curl|wget|python|headless/i;

/** Sporbar redirect: logger klik (anonymiseret IP-hash) og sender videre til affiliate-linket. */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  if (!/^[A-Za-z0-9]{4,20}$/.test(code)) return new NextResponse("Not found", { status: 404 });
  const link = await one<any>("SELECT id, target_url FROM affiliate_links WHERE code=$1", [code]);
  if (!link?.target_url || !/^https?:\/\//i.test(link.target_url)) return new NextResponse("Not found", { status: 404 });
  const ua = req.headers.get("user-agent") ?? "";
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  let ipHash: string | null = null;
  try {
    ipHash = ip ? hmac(`${ip}:${new Date().toISOString().slice(0, 10)}`, "ip") : null;
  } catch {}
  await query(
    `INSERT INTO affiliate_clicks (affiliate_link_id, ip_hash, user_agent, referer, is_bot, source) VALUES ($1,$2,$3,$4,$5,'redirect')`,
    [link.id, ipHash, ua.slice(0, 300), (req.headers.get("referer") ?? "").slice(0, 300), BOT.test(ua)],
  ).catch(() => undefined);
  return NextResponse.redirect(link.target_url, 302);
}
