import { query } from "./db";

/** Alle systemindstillinger med sikre standardværdier (alt betalt er slået FRA). */
export const DEFAULT_SETTINGS = {
  /** Global nødstop – stopper alle genereringer og publiceringer. */
  emergency_stop: false,
  /** Lav automatisk dagens videoer (to forskellige produkter pr. dag som standard). */
  auto_video: true,
  /** Hugging Face-token indtastet i dashboardet (krypteret). HF_TOKEN i Vercel har forrang. */
  hf_token_enc: null as null | string,
  /** Stemme til voiceover: "kvinde" eller "mand". */
  voice: "kvinde",
  /** Længde på AI-klippet i sekunder (højst 5). Kortere = mindre forbrug af den gratis kvote. */
  clip_seconds: 5,
  /** Sikkerhedsloft: maks antal GPU-kald pr. døgn (2 videoer ≈ 6 kald). */
  hf_max_runs_per_day: 10,
  /** Sat når Hugging Face melder kvoten opbrugt – jobs venter til dette tidspunkt. */
  hf_quota_wait_until: null as null | string,
  /** Avanceret: hvilke gratis Spaces der bruges. */
  hf_video_space: "https://zerogpu-aoti-wan2-2-fp8da-aoti-faster.hf.space",
  hf_tts_space: "https://resembleai-chatterbox-multilingual-tts.hf.space",
  hf_image_space: "https://black-forest-labs-flux-1-dev.hf.space",
  /** Budgetspærre for betalt forbrug. Skal være 0. */
  paid_budget_usd: 0,
  /** TikTok */
  tiktok_app_audited: false,
  tiktok_default_privacy: "SELF_ONLY",
  tiktok_require_manual_approval: true,
  /** Partner-Ads */
  partnerads_partner_id: "",
  partnerads_subid_param: "uid",
  partnerads_report_url: "",
  /** Content */
  videos_per_day: 2,
  timezone: "Europe/Copenhagen",
  default_commission_percent: 8,
  allowed_categories: [] as string[],
  /** Valgfri LLM til manuskripter (kræver godkendelse – fra som standard). */
  llm_scripts_enabled: false,
};

export type Settings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof Settings;

export async function getSettings(): Promise<Settings> {
  const rows = await query<{ key: string; value: any }>("SELECT key, value FROM system_settings");
  const out: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out as Settings;
}

export async function getSetting<K extends SettingKey>(key: K): Promise<Settings[K]> {
  const rows = await query<{ value: any }>("SELECT value FROM system_settings WHERE key=$1", [key]);
  return rows.length ? (rows[0].value as Settings[K]) : DEFAULT_SETTINGS[key];
}

export async function setSetting<K extends SettingKey>(key: K, value: Settings[K]): Promise<void> {
  if (key === "paid_budget_usd" && Number(value) !== 0) {
    throw new Error("Betalt budget kan ikke hæves fra systemet – kræver kodeændring og godkendelse.");
  }
  await query(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
