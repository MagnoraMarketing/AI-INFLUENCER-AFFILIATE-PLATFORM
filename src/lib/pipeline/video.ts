import { query, one } from "../db";
import { getSettings } from "../settings";
import { appUrl } from "../env";
import { hmac, randomToken } from "../crypto";
import { checkFreeAccess, logUsage } from "../fal/protection";
import { extractVideoUrl, getQueueResult, getQueueStatus, submitToQueue } from "../fal/client";
import { mirrorToR2 } from "../storage/r2";
import { primaryReferenceImage } from "./influencer";
import { ParkError } from "../jobs/errors";
import { enqueue } from "../jobs/engine";
import { log, errMsg } from "../logger";

export function webhookUrl(generationId: number, token: string) {
  const sig = hmac(`${generationId}:${token}`, "fal-webhook");
  return `${appUrl()}/api/webhooks/fal?gid=${generationId}&t=${encodeURIComponent(token)}&s=${encodeURIComponent(sig)}`;
}

function buildInput(endpoint: any, prompt: string, imageUrl: string | null) {
  const base = typeof endpoint.default_input === "object" && endpoint.default_input ? endpoint.default_input : {};
  const input: Record<string, unknown> = { ...base, prompt };
  if (endpoint.purpose === "image-to-video") input.image_url = imageUrl;
  if (endpoint.purpose === "text-to-video" && !("aspect_ratio" in input)) input.aspect_ratio = "9:16";
  return input;
}

/** Starter en gratis videogenerering hvis – og kun hvis – Free Usage Protection tillader det. */
export async function startGeneration(projectId: number, endpointOverride?: string) {
  const s = await getSettings();
  const endpointId = endpointOverride ?? s.fal_video_endpoint;
  const project = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
  if (!project) throw new Error("Projekt findes ikke");
  const script = await one<any>("SELECT * FROM video_scripts WHERE video_project_id=$1 ORDER BY version DESC LIMIT 1", [projectId]);
  if (!script) throw new Error("Intet manuskript");

  // Beskyttelse mod dobbeltgenerering
  const active = await one<any>(
    `SELECT id FROM video_generations WHERE video_project_id=$1 AND status IN ('PENDING','PROCESSING')`,
    [projectId],
  );
  if (active) return { skipped: "Generering kører allerede", generationId: active.id };
  const done = await one<any>(`SELECT id FROM video_generations WHERE video_project_id=$1 AND status='COMPLETED'`, [projectId]);
  if (done) return { skipped: "Video findes allerede", generationId: done.id };

  const endpoint = await one<any>("SELECT * FROM fal_endpoints WHERE endpoint_id=$1", [endpointId]);
  const imageUrl = project.profile_id ? await primaryReferenceImage(project.profile_id) : null;

  const decision = await checkFreeAccess(endpointId);
  await logUsage({
    endpoint_id: endpointId,
    action: decision.allowed ? "GUARD_ALLOW" : "GUARD_BLOCK",
    allowed: decision.allowed,
    reason: `${decision.label}: ${decision.reasons.join(" ")}`,
    estimated_cost_usd: decision.estimatedCostUsd,
    balance_before: decision.balanceUsd,
    details: { projectId },
  });
  if (!decision.allowed) {
    const status = decision.parkStatus ?? "BLOCKED";
    await setProjectStatus(projectId, status === "BLOCKED" ? "WAITING_FOR_FREE_GENERATION" : status, decision.label);
    throw new ParkError(status === "BLOCKED" ? "WAITING_FOR_FREE_GENERATION" : status, `${decision.label} – ${decision.reasons.join(" ")}`);
  }

  if (endpoint?.purpose === "image-to-video" && !imageUrl) {
    await setProjectStatus(projectId, "BLOCKED", "Mangler referencebillede af influenceren (AI Influencer → upload/URL)");
    throw new ParkError("BLOCKED", "Mangler referencebillede af influenceren");
  }

  const token = randomToken(18);
  const idem = `gen:${projectId}:${endpointId}:${script.version}`;
  const input = buildInput(endpoint, script.video_prompt, imageUrl);
  const gen = await one<any>(
    `INSERT INTO video_generations (video_project_id, endpoint_id, status, idempotency_key, webhook_token, input, estimated_cost_usd, guard_decision)
     VALUES ($1,$2,'PENDING',$3,$4,$5::jsonb,$6,$7::jsonb)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING *`,
    [projectId, endpointId, idem, token, JSON.stringify(input), decision.estimatedCostUsd, JSON.stringify(decision)],
  );
  if (!gen) return { skipped: "Idempotent: generering findes allerede" };

  try {
    const sub = await submitToQueue(endpointId, input, webhookUrl(gen.id, token));
    await query(
      `UPDATE video_generations SET status='PROCESSING', fal_request_id=$2, submitted_at=now(), attempts=attempts+1,
         output=jsonb_build_object('status_url',$3::text,'response_url',$4::text) WHERE id=$1`,
      [gen.id, sub.request_id, sub.status_url ?? null, sub.response_url ?? null],
    );
    await logUsage({ endpoint_id: endpointId, video_generation_id: gen.id, action: "SUBMIT", allowed: true, estimated_cost_usd: decision.estimatedCostUsd, details: { request_id: sub.request_id } });
    await setProjectStatus(projectId, "PROCESSING", null);
    return { generationId: gen.id, requestId: sub.request_id };
  } catch (e) {
    await query(`UPDATE video_generations SET status='FAILED', error=$2, finished_at=now() WHERE id=$1`, [gen.id, errMsg(e)]);
    await logUsage({ endpoint_id: endpointId, video_generation_id: gen.id, action: "ERROR", reason: errMsg(e) });
    await setProjectStatus(projectId, "FAILED", errMsg(e));
    throw e;
  }
}

async function setProjectStatus(projectId: number, status: string, error: string | null) {
  await query(`UPDATE video_projects SET status=$2::job_status, error=$3, updated_at=now() WHERE id=$1`, [projectId, status, error]);
}

/** Henter resultatet direkte fra fal (stoler aldrig på webhook-payload) og gemmer videoen. */
export async function finalizeGeneration(generationId: number) {
  const gen = await one<any>("SELECT * FROM video_generations WHERE id=$1", [generationId]);
  if (!gen) throw new Error("Generering findes ikke");
  if (gen.status === "COMPLETED") return { already: true };
  if (!gen.fal_request_id) throw new Error("Mangler request_id");
  const status = await getQueueStatus(gen.endpoint_id, gen.fal_request_id, gen.output?.status_url);
  if (status?.status !== "COMPLETED") return { pending: status?.status ?? "UKENDT" };
  let result: any;
  try {
    result = await getQueueResult(gen.endpoint_id, gen.fal_request_id, gen.output?.response_url);
  } catch (e) {
    await query(`UPDATE video_generations SET status='FAILED', error=$2, finished_at=now() WHERE id=$1`, [generationId, errMsg(e)]);
    await setProjectStatus(gen.video_project_id, "FAILED", `fal-fejl: ${errMsg(e)}`);
    await logUsage({ endpoint_id: gen.endpoint_id, video_generation_id: generationId, action: "ERROR", reason: errMsg(e) });
    return { failed: true };
  }
  const videoUrl = extractVideoUrl(result);
  if (!videoUrl) {
    await query(`UPDATE video_generations SET status='FAILED', error='Ingen video i output', output=$2::jsonb, finished_at=now() WHERE id=$1`, [generationId, JSON.stringify(result)]);
    await setProjectStatus(gen.video_project_id, "FAILED", "fal returnerede ingen video");
    return { failed: true };
  }
  const stored = await mirrorToR2(videoUrl, `projects/${gen.video_project_id}/video-${generationId}.mp4`, "video/mp4");
  await query(
    `INSERT INTO video_assets (video_project_id, kind, url, storage_key, mime_type, size_bytes, width, height, duration_s, source)
     VALUES ($1,'video',$2,$3,'video/mp4',$4,$5,$6,$7,$8)`,
    [gen.video_project_id, stored.url, stored.key, stored.size ?? result?.video?.file_size ?? null, result?.video?.width ?? null, result?.video?.height ?? null, result?.video?.duration ?? null, `fal:${gen.endpoint_id}`],
  );
  await query(
    `UPDATE video_generations SET status='COMPLETED', output = COALESCE(output,'{}'::jsonb) || $2::jsonb, finished_at=now() WHERE id=$1`,
    [generationId, JSON.stringify({ result })],
  );
  await query(`UPDATE video_projects SET production_cost_usd = production_cost_usd + COALESCE($2,0), updated_at=now() WHERE id=$1`, [gen.video_project_id, gen.estimated_cost_usd]);
  await logUsage({ endpoint_id: gen.endpoint_id, video_generation_id: generationId, action: "RESULT", allowed: true, estimated_cost_usd: gen.estimated_cost_usd, details: { video: stored.url } });
  await enqueue("video.compose", { projectId: gen.video_project_id }, { idempotencyKey: `compose:${gen.video_project_id}`, videoProjectId: gen.video_project_id, maxAttempts: 2 });
  return { videoUrl: stored.url };
}

/** Fallback hvis en webhook gik tabt: tjek generationer der har kørt > 3 min. Timeout efter 2 timer. */
export async function pollGenerations() {
  await query(
    `UPDATE video_generations SET status='FAILED', error='Compose afbrudt', finished_at=now()
     WHERE status IN ('PROCESSING','PENDING') AND idempotency_key LIKE 'compose:%' AND created_at < now() - interval '10 minutes'`,
  );
  // Nedbrud mellem oprettelse og indsendelse: vi ved ikke om fal modtog den → tæl den konservativt med i forbruget.
  await query(
    `UPDATE video_generations SET status='FAILED', error='Ukendt indsendelsesstatus (afbrudt)', finished_at=now(),
       submitted_at=COALESCE(submitted_at, created_at), output=COALESCE(output, '{"unknown_submit":true}'::jsonb)
     WHERE status='PENDING' AND created_at < now() - interval '10 minutes'`,
  );
  const rows = await query<any>(
    `SELECT id, submitted_at FROM video_generations WHERE status='PROCESSING' AND idempotency_key NOT LIKE 'compose:%'
       AND submitted_at < now() - interval '3 minutes' ORDER BY submitted_at LIMIT 10`,
  );
  const out: any[] = [];
  for (const r of rows) {
    if (Date.now() - new Date(r.submitted_at).getTime() > 2 * 3600_000) {
      await query(`UPDATE video_generations SET status='FAILED', error='Timeout (2 timer)', finished_at=now() WHERE id=$1`, [r.id]);
      out.push({ id: r.id, timeout: true });
      continue;
    }
    try {
      out.push({ id: r.id, ...(await finalizeGeneration(r.id)) });
    } catch (e) {
      out.push({ id: r.id, error: errMsg(e) });
    }
  }
  return out;
}

/**
 * Færdiggørelse: lægger evt. voiceover på via fal ffmpeg-endpoint (SAMME gratis-vagt).
 * Hvis ikke tilladt, bruges den rå video, og projektet sendes til godkendelse alligevel.
 */
export async function composeAndQueuePublish(projectId: number) {
  const s = await getSettings();
  const video = await one<any>("SELECT * FROM video_assets WHERE video_project_id=$1 AND kind='video' ORDER BY id DESC LIMIT 1", [projectId]);
  if (!video) throw new Error("Ingen video at færdiggøre");
  const audio = await one<any>("SELECT * FROM video_assets WHERE video_project_id=$1 AND kind='audio' ORDER BY id DESC LIMIT 1", [projectId]);
  let finalUrl = video.url;
  let note = "Rå video (ingen voiceover)";
  if (audio && s.fal_compose_endpoint) {
    const ep = await one<any>("SELECT * FROM fal_endpoints WHERE endpoint_id=$1", [s.fal_compose_endpoint]);
    const decision = ep ? await checkFreeAccess(s.fal_compose_endpoint, { snapshot: false }) : null;
    if (decision?.allowed) {
      const gen = await one<any>(
        `INSERT INTO video_generations (video_project_id, endpoint_id, status, idempotency_key, input, estimated_cost_usd, guard_decision)
         VALUES ($1,$2,'PENDING',$3,$4::jsonb,$5,$6::jsonb) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
        [projectId, s.fal_compose_endpoint, `compose:${projectId}:${video.id}`, JSON.stringify({ video_url: video.url, audio_url: audio.url }), decision.estimatedCostUsd, JSON.stringify(decision)],
      );
      if (gen) {
        try {
          const sub = await submitToQueue(s.fal_compose_endpoint, { video_url: video.url, audio_url: audio.url });
          // Markeres som indsendt med output != null, så den altid tæller i gratis-regnskabet.
          await query(
            `UPDATE video_generations SET status='PROCESSING', fal_request_id=$2, submitted_at=now(), attempts=1, output='{"compose":true}'::jsonb WHERE id=$1`,
            [gen.id, sub.request_id],
          );
          await logUsage({ endpoint_id: s.fal_compose_endpoint, video_generation_id: gen.id, action: "SUBMIT", allowed: true, estimated_cost_usd: decision.estimatedCostUsd, details: { projectId, compose: true } });
          let finalStatus = "FAILED";
          for (let i = 0; i < 8; i++) {
            await new Promise((r) => setTimeout(r, 2500));
            const st = await getQueueStatus(s.fal_compose_endpoint, sub.request_id, sub.status_url);
            if (st?.status === "COMPLETED") {
              const res = await getQueueResult(s.fal_compose_endpoint, sub.request_id, sub.response_url);
              const url = extractVideoUrl(res);
              if (url) {
                const stored = await mirrorToR2(url, `projects/${projectId}/final.mp4`, "video/mp4");
                finalUrl = stored.url;
                note = "Video med voiceover";
                finalStatus = "COMPLETED";
              }
              break;
            }
          }
          await query(
            `UPDATE video_generations SET status=$2::job_status, finished_at=now(), error=CASE WHEN $2='FAILED' THEN 'Timeout/ingen output – rå video brugt' END WHERE id=$1`,
            [gen.id, finalStatus],
          );
        } catch (e) {
          await query(`UPDATE video_generations SET status='FAILED', error=$2, finished_at=now() WHERE id=$1`, [gen.id, errMsg(e)]);
          await log("warn", "compose", `Voiceover-merge fejlede for projekt ${projectId}: ${errMsg(e)}`);
        }
      }
    } else if (decision) {
      note = `Rå video – voiceover-merge blokeret: ${decision.label}`;
    }
  }
  await query(
    `INSERT INTO video_assets (video_project_id, kind, url, mime_type, source) VALUES ($1,'final',$2,'video/mp4',$3)`,
    [projectId, finalUrl, note],
  );
  await query(`UPDATE video_projects SET stage='READY', status='WAITING_FOR_APPROVAL', error=NULL, updated_at=now() WHERE id=$1`, [projectId]);
  const project = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
  await query(
    `INSERT INTO publishing_jobs (video_project_id, status, scheduled_at, title, privacy_level)
     VALUES ($1,'WAITING_FOR_APPROVAL',$2,$3,$4) ON CONFLICT (video_project_id) DO NOTHING`,
    [projectId, project.slot_at ?? new Date(Date.now() + 3600_000).toISOString(), (project.caption ?? project.title ?? "").slice(0, 2200), s.tiktok_default_privacy],
  );
  return { finalUrl, note };
}
