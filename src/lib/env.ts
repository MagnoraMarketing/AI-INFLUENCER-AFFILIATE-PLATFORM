// Server-side environment access. Never import this from client components.

export function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export function appUrl(): string {
  const explicit = env("APP_URL");
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = env("VERCEL_PROJECT_PRODUCTION_URL") ?? env("VERCEL_URL");
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}

/** Which integrations are configured (booleans only – never values). */
export function configStatus() {
  return {
    database: !!env("DATABASE_URL"),
    adminPassword: !!env("ADMIN_PASSWORD"),
    appSecret: (env("APP_SECRET")?.length ?? 0) >= 32,
    cronSecret: !!env("CRON_SECRET"),
    huggingface: !!env("HF_TOKEN"),
    tiktok: !!env("TIKTOK_CLIENT_KEY") && !!env("TIKTOK_CLIENT_SECRET"),
    partnerAdsKey: !!env("PARTNERADS_KEY"),
  };
}
