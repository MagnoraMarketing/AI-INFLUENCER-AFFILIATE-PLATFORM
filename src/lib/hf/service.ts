// Hugging Face-tjenester: token, konto-tjek, gratis-vagt, logning og de tre modeller.
import { one, query } from "../db";
import { env } from "../env";
import { decrypt } from "../crypto";
import { getSettings, setSetting } from "../settings";
import { log, errMsg } from "../logger";
import { callSpace, downloadFromSpace, fileData, HfQuotaError, uploadToSpace, whoami } from "./gradio";
import { evaluateHfGuard, HfGuardDecision } from "./guard";
import { ParkError } from "../jobs/errors";

export { HfQuotaError };

export async function hfToken(): Promise<string | null> {
  const fromEnv = env("HF_TOKEN");
  if (fromEnv) return fromEnv;
  const s = await getSettings();
  if (!s.hf_token_enc) return null;
  try {
    return decrypt(s.hf_token_enc);
  } catch {
    return null;
  }
}

export async function hfRunsLast24h(): Promise<number> {
  const r = await one<{ c: number }>("SELECT count(*)::int AS c FROM generation_logs WHERE action='SUBMIT' AND created_at > now() - interval '24 hours'");
  return Number(r?.c ?? 0);
}

export async function logGen(e: { model?: string | null; action: string; allowed?: boolean | null; reason?: string | null; projectId?: number | null; generationId?: number | null; seconds?: number | null; details?: unknown }) {
  await query(
    `INSERT INTO generation_logs (provider, model, video_generation_id, video_project_id, action, allowed, reason, cost_dkk, seconds, details)
     VALUES ('huggingface',$1,$2,$3,$4,$5,$6,0,$7,$8::jsonb)`,
    [e.model ?? null, e.generationId ?? null, e.projectId ?? null, e.action, e.allowed ?? null, e.reason ?? null, e.seconds ?? null, e.details ? JSON.stringify(e.details) : null],
  );
}

export interface HfStatus extends HfGuardDecision {
  connected: boolean;
  account: { name: string; isPro: boolean; canPay: boolean } | null;
  runsLast24h: number;
  maxRuns: number;
}

/** Fuldt gratis-tjek før hvert GPU-kald. */
export async function checkHf(): Promise<HfStatus> {
  const s = await getSettings();
  const token = await hfToken();
  let account: HfStatus["account"] = null;
  let accountError: string | null = null;
  if (token) {
    try {
      account = await whoami(token);
    } catch (e) {
      accountError = errMsg(e);
    }
  }
  const runs = await hfRunsLast24h();
  const d = evaluateHfGuard({
    tokenPresent: !!token,
    account,
    accountError,
    emergencyStop: !!s.emergency_stop,
    runsLast24h: runs,
    maxRunsPerDay: Number(s.hf_max_runs_per_day) || 10,
    quotaWaitUntil: s.hf_quota_wait_until,
    paidBudget: Number(s.paid_budget_usd),
  });
  return { ...d, connected: !!account, account, runsLast24h: runs, maxRuns: Number(s.hf_max_runs_per_day) || 10 };
}

/** Kører ét GPU-kald under vagten. Kvote-fejl sætter en pause til næste døgn. */
async function guardedCall<T>(model: string, projectId: number | null, fn: (token: string) => Promise<T>): Promise<T> {
  const st = await checkHf();
  await logGen({ model, action: st.allowed ? "ALLOW" : "BLOCK", allowed: st.allowed, reason: `${st.label}: ${st.reasons.join(" ")}`, projectId });
  if (!st.allowed) {
    throw new ParkError(st.parkStatus ?? "BLOCKED", `${st.label} – ${st.reasons.join(" ")}`);
  }
  const token = (await hfToken())!;
  const t0 = Date.now();
  await logGen({ model, action: "SUBMIT", allowed: true, projectId });
  try {
    const r = await fn(token);
    await logGen({ model, action: "RESULT", allowed: true, projectId, seconds: (Date.now() - t0) / 1000 });
    return r;
  } catch (e) {
    if (e instanceof HfQuotaError) {
      // Kvoten fyldes løbende op igen – prøv igen om 6 timer (imens laves videoer uden GPU).
      const until = new Date(Date.now() + 6 * 3600_000).toISOString();
      await setSetting("hf_quota_wait_until", until);
      await logGen({ model, action: "QUOTA", allowed: false, reason: errMsg(e), projectId });
      await log("warn", "huggingface", `Gratis GPU-kvote brugt – venter til ${until}`);
        throw new ParkError("WAITING_FOR_FREE_GENERATION", "VENTER – DAGENS GRATIS KVOTE BRUGT");
    }
    await logGen({ model, action: "ERROR", allowed: true, reason: errMsg(e), projectId, seconds: (Date.now() - t0) / 1000 });
    throw e;
  }
}

const VOICES: Record<string, string> = {
  // Skandinavisk kvindestemme (norsk prøve) – udtalen styres af sprogkoden "da".
  kvinde: "https://storage.googleapis.com/chatterbox-demo-samples/mtl_prompts/no_f1.flac",
  mand: "https://storage.googleapis.com/chatterbox-demo-samples/mtl_prompts/da_m1.flac",
};

/** Deler tekst i bidder på højst `max` tegn ved sætningsgrænser. */
export function splitForTts(text: string, max = 280): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if ((cur + " " + s).trim().length <= max) cur = (cur + " " + s).trim();
    else {
      if (cur) out.push(cur);
      if (s.length <= max) cur = s;
      else {
        // meget lang sætning: del ved komma/ord
        let rest = s;
        while (rest.length > max) {
          const cut = Math.max(rest.lastIndexOf(",", max), rest.lastIndexOf(" ", max));
          out.push(rest.slice(0, cut > 40 ? cut + 1 : max).trim());
          rest = rest.slice(cut > 40 ? cut + 1 : max).trim();
        }
        cur = rest;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Dansk voiceover (Chatterbox Multilingual). Returnerer én WAV pr. tekstbid. */
export async function hfVoice(text: string, projectId: number | null): Promise<Uint8Array[]> {
  const s = await getSettings();
  const ref = VOICES[s.voice] ?? VOICES.kvinde;
  const parts = splitForTts(text);
  const out: Uint8Array[] = [];
  for (const part of parts) {
    out.push(
      await guardedCall("chatterbox-multilingual", projectId, async (token) => {
        const data = await callSpace(s.hf_tts_space, token, "generate_tts_audio", [part, "da", fileData(ref), 0.5, 0.8, 0, 0.5], 180_000);
        return downloadFromSpace(s.hf_tts_space, token, data[0]);
      }),
    );
  }
  return out;
}

/** Wan 2.2 image-to-video. Returnerer MP4-bytes (ca. 480×832, 16 fps). */
export async function hfVideo(image: Uint8Array, prompt: string, projectId: number | null): Promise<Uint8Array> {
  const s = await getSettings();
  const seconds = Math.min(5, Math.max(2, Number(s.clip_seconds) || 5));
  return guardedCall("wan-2.2-i2v", projectId, async (token) => {
    const img = await uploadToSpace(s.hf_video_space, token, image, "reference.jpg", "image/jpeg");
    const data = await callSpace(s.hf_video_space, token, "generate_video", [img, prompt, 6, "", seconds, 1, 1, 42, true], 280_000);
    const video = data[0]?.video ?? data[0];
    return downloadFromSpace(s.hf_video_space, token, video);
  });
}

/** FLUX.1-dev: laver et fotorealistisk referencebillede af influenceren (lodret). */
export async function hfImage(prompt: string): Promise<Uint8Array> {
  const s = await getSettings();
  return guardedCall("flux.1-dev", null, async (token) => {
    const data = await callSpace(s.hf_image_space, token, "infer", [prompt, 0, true, 576, 1024, 3.5, 28], 180_000);
    return downloadFromSpace(s.hf_image_space, token, data[0]);
  });
}
