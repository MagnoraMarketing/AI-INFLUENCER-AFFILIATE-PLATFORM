import { NextResponse } from "next/server";
import { authorizeUrl } from "@/lib/tiktok/api";
import { randomToken } from "@/lib/crypto";
import { isAdmin } from "@/lib/auth";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isAdmin())) return NextResponse.redirect(new URL("/login", req.url));
  if (!env("TIKTOK_CLIENT_KEY") || !env("TIKTOK_CLIENT_SECRET")) {
    return NextResponse.redirect(new URL("/tiktok?error=missing_keys", req.url));
  }
  const state = randomToken(16);
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set("tt_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
