import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { exchangeCode, getUserInfo } from "@/lib/tiktok/api";
import { saveAccount } from "@/lib/tiktok/accounts";
import { safeEqual } from "@/lib/crypto";
import { log, errMsg } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const c = await cookies();
  const state = c.get("tt_state")?.value ?? "";
  const got = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const back = (q: string) => {
    const r = NextResponse.redirect(new URL(`/tiktok?${q}`, req.url));
    r.cookies.delete("tt_state");
    return r;
  };
  if (url.searchParams.get("error")) return back(`error=${encodeURIComponent(url.searchParams.get("error_description") ?? url.searchParams.get("error")!)}`);
  if (!code || !state || !safeEqual(state, got)) return back("error=invalid_state");
  try {
    const tok = await exchangeCode(code);
    const user = await getUserInfo(tok.access_token);
    await saveAccount(tok, user);
    await log("info", "tiktok", `TikTok-konto forbundet (${user?.display_name ?? tok.open_id.slice(0, 6)}) – scopes: ${tok.scope}`);
    return back("connected=1");
  } catch (e) {
    await log("error", "tiktok", `OAuth fejlede: ${errMsg(e)}`);
    return back(`error=${encodeURIComponent(errMsg(e))}`);
  }
}
