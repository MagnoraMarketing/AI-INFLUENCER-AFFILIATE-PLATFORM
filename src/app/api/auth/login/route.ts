import { NextResponse } from "next/server";
import { checkPassword, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const form = await req.formData();
  const pw = String(form.get("password") ?? "");
  await new Promise((r) => setTimeout(r, 400)); // bremser brute force
  if (!process.env.ADMIN_PASSWORD || !process.env.APP_SECRET) {
    return NextResponse.redirect(new URL("/login?error=config", req.url), 303);
  }
  if (!checkPassword(pw)) return NextResponse.redirect(new URL("/login?error=1", req.url), 303);
  const res = NextResponse.redirect(new URL("/", req.url), 303);
  res.cookies.set(SESSION_COOKIE, signSession(), sessionCookieOptions);
  return res;
}
