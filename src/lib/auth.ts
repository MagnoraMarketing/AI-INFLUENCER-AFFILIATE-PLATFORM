// Admin-session: HMAC-signeret cookie. Ingen hemmeligheder i klienten.
import { cookies } from "next/headers";
import crypto from "node:crypto";

export const SESSION_COOKIE = "aiap_session";
const MAX_AGE_S = 60 * 60 * 24 * 7;

function key() {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error("APP_SECRET mangler eller er for kort");
  return s;
}

export function signSession(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + MAX_AGE_S;
  const payload = `admin.${exp}`;
  const sig = crypto.createHmac("sha256", key()).update(`session:${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [who, expStr, sig] = parts;
  const exp = Number(expStr);
  if (who !== "admin" || !isFinite(exp) || exp * 1000 < Date.now()) return false;
  let expected: string;
  try {
    expected = crypto.createHmac("sha256", key()).update(`session:${who}.${expStr}`).digest("base64url");
  } catch {
    return false;
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function isAdmin(): Promise<boolean> {
  const c = await cookies();
  return verifySessionToken(c.get(SESSION_COOKIE)?.value);
}

export async function requireAdmin() {
  if (!(await isAdmin())) throw new Error("Ikke autoriseret");
}

export function checkPassword(input: string): boolean {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return false;
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE_S,
};
