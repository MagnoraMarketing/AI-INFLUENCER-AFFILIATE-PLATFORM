// Videopipeline – 100 % gratis:
//   1) voiceover (content.voice)  → Hugging Face Chatterbox (dansk)
//   2) AI-klip   (video.generate) → Hugging Face Wan 2.2 image-to-video fra influencerens referencebillede
//   3) samling   (video.compose)  → ffmpeg i Vercel Function: 1080×1920, 30 fps, H.264, undertekster
// Alle GPU-kald går gennem gratis-vagten i hf/service.ts. Intet kan koste penge.
import { query, one } from "../db";
import { getSettings } from "../settings";
import { ParkError } from "../jobs/errors";
import { enqueue } from "../jobs/engine";
import { log, errMsg } from "../logger";
import { primaryReferenceImage } from "./influencer";
import { hfVideo } from "../hf/service";
import { fetchBytes, saveMedia } from "../media/store";
import { composeTikTok, stillClip, thumbnail, toJpeg } from "../video/ffmpeg";

async function setProjectStatus(projectId: number, status: string, error: string | null, stage?: string) {
  await query(
    `UPDATE video_projects SET status=$2::job_status, error=$3, stage=COALESCE($4, stage), updated_at=now() WHERE id=$1`,
    [projectId, status, error, stage ?? null],
  );
}

/** Kortere, engelsk bevægelsesprompt til videomodellen (Wan forstår engelsk bedst). */
export function motionPrompt() {
  return [
    "The woman looks into the camera and talks enthusiastically like a TikTok creator,",
    "natural small head movements and hand gestures, friendly smile,",
    "handheld smartphone selfie footage, natural daylight, realistic skin, stable face identity",
  ].join(" ");
}

/** Laver AI-klippet. Beskyttet mod dobbeltgenerering (unik idempotency-nøgle + aktiv-tjek). */
export async function startGeneration(projectId: number) {
  const project = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
  if (!project) throw new Error("Projekt findes ikke");
  const script = await one<any>("SELECT * FROM video_scripts WHERE video_project_id=$1 ORDER BY version DESC LIMIT 1", [projectId]);
  if (!script) throw new Error("Intet manuskript");

  const done = await one<any>(`SELECT id FROM video_generations WHERE video_project_id=$1 AND status='COMPLETED' AND endpoint_id='hf:wan-2.2'`, [projectId]);
  if (done) {
    await enqueue("video.compose", { projectId }, { idempotencyKey: `compose:${projectId}:${done.id}`, videoProjectId: projectId, maxAttempts: 2 });
    return { skipped: "Klip findes allerede", generationId: done.id };
  }
  const active = await one<any>(
    `SELECT id FROM video_generations WHERE video_project_id=$1 AND status IN ('PENDING','PROCESSING') AND created_at > now() - interval '10 minutes'`,
    [projectId],
  );
  if (active) return { skipped: "Generering kører allerede", generationId: active.id };
  // Gamle hængende forsøg (fx afbrudt funktion) markeres som fejlet
  await query(`UPDATE video_generations SET status='FAILED', error='Afbrudt', finished_at=now() WHERE video_project_id=$1 AND status IN ('PENDING','PROCESSING')`, [projectId]);

  const refUrl = project.profile_id ? await primaryReferenceImage(project.profile_id) : null;
  if (!refUrl) {
    await setProjectStatus(projectId, "BLOCKED", "Mangler billede af influenceren – gå til Video & AI og tryk 'Lav billede gratis' eller upload et.");
    throw new ParkError("BLOCKED", "Mangler referencebillede af influenceren");
  }
  const image = await toJpeg((await fetchBytes(refUrl)).bytes);
  const prompt = motionPrompt();

  const gen = await one<any>(
    `INSERT INTO video_generations (video_project_id, endpoint_id, status, idempotency_key, input, estimated_cost_usd, submitted_at, attempts)
     VALUES ($1,'hf:wan-2.2','PROCESSING',$2,$3::jsonb,0,now(),1) RETURNING id`,
    [projectId, `gen:${projectId}:${script.version}:${Date.now()}`, JSON.stringify({ prompt, reference: refUrl })],
  );
  await setProjectStatus(projectId, "PROCESSING", null, "VIDEO");
  try {
    let clip: Uint8Array;
    try {
      clip = await hfVideo(image, prompt, projectId);
    } catch (e) {
      if (!(e instanceof ParkError)) throw e;
      // Ingen gratis GPU lige nu (kvote brugt / ikke forbundet) → gratis klip uden GPU, så videoen bliver færdig nu.
      await log("info", "video", `Projekt ${projectId}: ${e.message} – laver gratis video uden AI-bevægelse (billede + zoom)`);
      const still = await stillClip(image, 5);
      const media = await saveMedia(still, { kind: "clip", mime: "video/mp4", projectId });
      await query(
        `INSERT INTO video_assets (video_project_id, kind, url, media_id, mime_type, size_bytes, source) VALUES ($1,'video',$2,$3,'video/mp4',$4,'ffmpeg:still')`,
        [projectId, media.url, media.id, media.size],
      );
      await query(`UPDATE video_generations SET status='FAILED', error=$2, finished_at=now() WHERE id=$1`, [gen!.id, `Gratis GPU ikke tilgængelig – brugte billede + zoom`]);
      await enqueue("video.compose", { projectId }, { idempotencyKey: `compose:${projectId}:still:${gen!.id}`, videoProjectId: projectId, maxAttempts: 2 });
      return { generationId: gen!.id, fallback: "still" };
    }
    const media = await saveMedia(clip, { kind: "clip", mime: "video/mp4", projectId });
    await query(
      `INSERT INTO video_assets (video_project_id, kind, url, media_id, mime_type, size_bytes, source) VALUES ($1,'video',$2,$3,'video/mp4',$4,'huggingface:wan-2.2')`,
      [projectId, media.url, media.id, media.size],
    );
    await query(`UPDATE video_generations SET status='COMPLETED', provider_ref=$2, output=$3::jsonb, finished_at=now() WHERE id=$1`, [
      gen!.id,
      `hf-${gen!.id}`,
      JSON.stringify({ media_id: media.id }),
    ]);
    await enqueue("video.compose", { projectId }, { idempotencyKey: `compose:${projectId}:${gen!.id}`, videoProjectId: projectId, maxAttempts: 2 });
    return { generationId: gen!.id, media: media.id };
  } catch (e) {
    const parked = e instanceof ParkError;
    await query(`UPDATE video_generations SET status=$2::job_status, error=$3, finished_at=now() WHERE id=$1`, [gen!.id, parked ? e.status : "FAILED", errMsg(e)]);
    await setProjectStatus(projectId, parked ? e.status : "FAILED", errMsg(e));
    throw e;
  }
}

/** Samler den endelige TikTok-video (gratis, ffmpeg) og sender den til godkendelse. */
export async function composeAndQueuePublish(projectId: number) {
  const s = await getSettings();
  const project = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
  if (!project) throw new Error("Projekt findes ikke");
  const clipAsset = await one<any>("SELECT * FROM video_assets WHERE video_project_id=$1 AND kind='video' ORDER BY id DESC LIMIT 1", [projectId]);
  if (!clipAsset) throw new Error("Intet AI-klip at samle");
  const audioAsset = await one<any>("SELECT * FROM video_assets WHERE video_project_id=$1 AND kind='audio' ORDER BY id DESC LIMIT 1", [projectId]);
  const script = await one<any>("SELECT * FROM video_scripts WHERE video_project_id=$1 ORDER BY version DESC LIMIT 1", [projectId]);

  await setProjectStatus(projectId, "PROCESSING", null, "COMPOSE");
  const clip = (await fetchBytes(clipAsset.url)).bytes;
  const audio = audioAsset ? (await fetchBytes(audioAsset.url)).bytes : null;
  const product = project.product_id ? await one<any>("SELECT image_url, price FROM products WHERE id=$1", [project.product_id]) : null;
  let productImage: Uint8Array | null = null;
  if (product?.image_url) {
    try {
      productImage = await toJpeg((await fetchBytes(product.image_url)).bytes);
    } catch (e) {
      await log("warn", "compose", `Produktbillede kunne ikke hentes (${errMsg(e)}) – video laves uden produktkort`);
    }
  }
  const price = product?.price ? `${new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 }).format(Number(product.price))} kr.` : null;
  const t0 = Date.now();
  const final = await composeTikTok({
    clip,
    audio,
    text: script?.full_text ?? project.hook ?? "",
    tag: "AI-genereret · Annonce",
    cta: "Link i bio",
    productImage,
    price,
  });
  const media = await saveMedia(final.bytes, { kind: "final", mime: "video/mp4", projectId });
  let thumbUrl: string | null = null;
  try {
    const t = await saveMedia(await thumbnail(final.bytes, 1.5), { kind: "thumbnail", mime: "image/jpeg", projectId });
    thumbUrl = t.url;
    await query(`INSERT INTO video_assets (video_project_id, kind, url, media_id, mime_type, source) VALUES ($1,'thumbnail',$2,$3,'image/jpeg','ffmpeg')`, [projectId, t.url, t.id]);
  } catch (e) {
    await log("warn", "compose", `Thumbnail fejlede: ${errMsg(e)}`);
  }
  await query(
    `INSERT INTO video_assets (video_project_id, kind, url, media_id, mime_type, size_bytes, width, height, duration_s, source)
     VALUES ($1,'final',$2,$3,'video/mp4',$4,1080,1920,$5,$6)`,
    [projectId, media.url, media.id, media.size, final.duration, audio ? "ffmpeg: AI-klip + voiceover + undertekster" : "ffmpeg: AI-klip + undertekster (uden voiceover)"],
  );
  await query(`UPDATE video_projects SET stage='READY', status='WAITING_FOR_APPROVAL', error=NULL, updated_at=now() WHERE id=$1`, [projectId]);
  const caption = String(project.caption ?? project.title ?? "").slice(0, 2200);
  await query(
    `INSERT INTO publishing_jobs (video_project_id, status, scheduled_at, title, privacy_level)
     VALUES ($1,'WAITING_FOR_APPROVAL',$2,$3,$4) ON CONFLICT (video_project_id) DO NOTHING`,
    [projectId, project.slot_at ?? new Date(Date.now() + 3600_000).toISOString(), caption, s.tiktok_default_privacy],
  );
  await log("info", "compose", `Video ${projectId} færdig (${final.duration.toFixed(1)} s, ${(media.size / 1e6).toFixed(1)} MB) på ${Math.round((Date.now() - t0) / 1000)} s`);
  return { finalUrl: media.url, thumbnail: thumbUrl, seconds: final.duration };
}
