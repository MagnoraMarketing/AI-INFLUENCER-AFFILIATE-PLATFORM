import { query } from "./db";

/** Alle systemindstillinger med sikre standardværdier (alt betalt er slået FRA). */
export const DEFAULT_SETTINGS = {
  /** Global nødstop – stopper alle genereringer og publiceringer. */
  emergency_stop: false,
  /** fal.ai videogenerering må kun køre når gratis adgang er verificeret. */
  fal_generation_enabled: false,
  /** Valgt fal endpoint til video. */
  fal_video_endpoint: "fal-ai/kling-video/v2.1/standard/image-to-video",
  /** Valgfrit endpoint til at lægge voiceover på video (samme gratis-vagt). */
  fal_compose_endpoint: "fal-ai/ffmpeg-api/merge-audio-video",
  /** Manuel attestering af gratis (kampagne-)credits fra fal.ai. */
  fal_free_credit_attestation: null as null | {
    amount_usd: number;
    expires_at: string | null;
    note: string;
    attested_at: string;
  },
  /** Brugeren har bekræftet at auto top-up er slået fra i fal.ai-dashboardet. */
  fal_auto_topup_disabled_confirmed: false,
  /** Maks antal gratis genereringer pr. døgn (sikkerhedsloft). */
  fal_max_generations_per_day: 2,
  /** Budgetspærre for betalt forbrug i USD. Skal være 0. */
  paid_budget_usd: 0,
  /** ElevenLabs bruges kun hvis kontoen er på gratis-tier. */
  tts_enabled: true,
  tts_voice_id: "XrExE9yKIg1WjnnlVkGX",
  tts_model_id: "eleven_multilingual_v2",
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
