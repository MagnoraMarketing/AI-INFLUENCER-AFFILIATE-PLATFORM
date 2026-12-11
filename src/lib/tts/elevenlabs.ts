// Dansk voiceover via ElevenLabs – KUN når kontoen er på gratis-tier og har kvote tilbage.
// Gratis-tier kan ikke købe ekstra tegn (can_extend_character_limit=false), så ingen betaling er mulig.
import { env } from "../env";

const BASE = "https://api.elevenlabs.io/v1";

export interface TtsGuard {
  allowed: boolean;
  reason: string;
  tier: string | null;
  remaining: number | null;
}

export async function getSubscription(): Promise<any> {
  const res = await fetch(`${BASE}/user/subscription`, {
    headers: { "xi-api-key": env("ELEVENLABS_API_KEY") ?? "" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}`);
  return res.json();
}

export function evaluateTtsGuard(sub: any, chars: number): TtsGuard {
  const tier = sub?.tier ?? null;
  const used = Number(sub?.character_count);
  const limit = Number(sub?.character_limit);
  const remaining = isFinite(used) && isFinite(limit) ? limit - used : null;
  if (tier !== "free") return { allowed: false, reason: `Konto er ikke gratis-tier (${tier}) – kræver godkendelse`, tier, remaining };
  if (sub?.can_extend_character_limit || sub?.allowed_to_extend_character_limit) {
    return { allowed: false, reason: "Kontoen kan købe ekstra tegn – blokeret", tier, remaining };
  }
  if (Number(sub?.current_overage?.amount ?? 0) > 0) return { allowed: false, reason: "Konto har overforbrug", tier, remaining };
  if (remaining === null) return { allowed: false, reason: "Kvote ukendt", tier, remaining };
  if (remaining < chars) return { allowed: false, reason: `Ikke nok gratis tegn (${remaining} tilbage, behov ${chars})`, tier, remaining };
  return { allowed: true, reason: `Gratis-tier: ${remaining} tegn tilbage`, tier, remaining };
}

export async function checkTts(chars: number): Promise<TtsGuard> {
  if (!env("ELEVENLABS_API_KEY")) return { allowed: false, reason: "ELEVENLABS_API_KEY ikke sat", tier: null, remaining: null };
  try {
    return evaluateTtsGuard(await getSubscription(), chars);
  } catch (e) {
    return { allowed: false, reason: `Kunne ikke verificere kvote: ${(e as Error).message}`, tier: null, remaining: null };
  }
}

export async function synthesize(text: string, voiceId: string, modelId: string): Promise<ArrayBuffer> {
  const res = await fetch(`${BASE}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": env("ELEVENLABS_API_KEY") ?? "", "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({
      text,
      model_id: modelId,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs TTS ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.arrayBuffer();
}
