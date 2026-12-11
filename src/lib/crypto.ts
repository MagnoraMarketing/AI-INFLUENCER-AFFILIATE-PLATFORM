import crypto from "node:crypto";

function secret(): Buffer {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error("APP_SECRET mangler eller er for kort (min. 32 tegn).");
  return crypto.createHash("sha256").update(s).digest();
}

export function hmac(data: string, purpose = "default"): string {
  return crypto.createHmac("sha256", secret()).update(`${purpose}:${data}`).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** AES-256-GCM encryption for secrets at rest (OAuth tokens). */
export function encrypt(plain: string): string {
  const key = crypto.createHash("sha256").update(Buffer.concat([secret(), Buffer.from("enc")])).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decrypt(payload: string): string {
  const [v, iv, tag, data] = payload.split(".");
  if (v !== "v1") throw new Error("Ukendt krypteringsformat");
  const key = crypto.createHash("sha256").update(Buffer.concat([secret(), Buffer.from("enc")])).digest();
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}
