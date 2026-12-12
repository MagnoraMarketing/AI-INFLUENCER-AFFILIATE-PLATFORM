import { query, one } from "../db";
import { getSettings } from "../settings";
import { generateScript } from "../content/script";
import { buildTrackedUrl } from "../partnerads/feed";
import { randomToken } from "../crypto";
import { addDays, cphDate, cphToUtc } from "../time";
import { getActiveProfile } from "./influencer";
import { enqueue } from "../jobs/engine";
import { hfVoice } from "../hf/service";
import { concatAudio } from "../video/ffmpeg";
import { saveMedia } from "../media/store";
import { log } from "../logger";
import { ParkError } from "../jobs/errors";

/** Opretter videoprojekter for dagens og morgendagens slots (idempotent via UNIQUE(product_id, slot_at) + jobnøgle). */
export async function planUpcomingSlots(days = 2) {
  const s = await getSettings();
  if (!s.auto_video) return { created: [], note: "Automatisk video er slået fra" };
  const slots = await query<{ slot_time: string }>("SELECT slot_time FROM publishing_schedule WHERE is_active ORDER BY slot_time");
  const profile = await getActiveProfile();
  const created: number[] = [];
  const today = cphDate();
  for (let d = 0; d < days; d++) {
    const date = addDays(today, d);
    for (const slot of slots.slice(0, Number(s.videos_per_day) || 2)) {
      const at = cphToUtc(date, slot.slot_time);
      if (at.getTime() < Date.now() - 30 * 60_000) continue;
      const exists = await one("SELECT id FROM video_projects WHERE slot_at=$1", [at.toISOString()]);
      if (exists) continue;
      const product = await one<any>(
        `SELECT p.* FROM products p JOIN affiliate_programs ap ON ap.id=p.program_id AND ap.is_approved AND ap.is_active
         WHERE NOT p.is_excluded AND COALESCE(p.score,0) > 0 AND p.in_stock IS NOT FALSE
           AND NOT EXISTS (SELECT 1 FROM video_projects vp WHERE vp.product_id=p.id AND vp.created_at > now() - interval '14 days')
         ORDER BY (EXISTS (SELECT 1 FROM video_projects vp2 JOIN products p2 ON p2.id=vp2.product_id
                           WHERE p2.program_id=p.program_id AND vp2.slot_at::date = $1::date)) ASC,
                  p.score DESC NULLS LAST, p.id LIMIT 1`,
        [at.toISOString()],
      );
      if (!product) {
        await log("warn", "content", `Intet rangeret produkt til slot ${date} ${slot.slot_time}`);
        continue;
      }
      const project = await one<any>(
        `INSERT INTO video_projects (product_id, profile_id, slot_at, status, stage) VALUES ($1,$2,$3,'PENDING','SCRIPT')
         ON CONFLICT (product_id, slot_at) DO NOTHING RETURNING id`,
        [product.id, profile.id, at.toISOString()],
      );
      if (!project) continue;
      await ensureAffiliateLink(project.id, product);
      await enqueue("content.script", { projectId: project.id }, { idempotencyKey: `script:${project.id}:1`, videoProjectId: project.id, productId: product.id });
      created.push(project.id);
    }
  }
  return { created };
}

export async function createProjectForProduct(productId: number) {
  const product = await one<any>(
    `SELECT p.* FROM products p JOIN affiliate_programs ap ON ap.id=p.program_id AND ap.is_approved WHERE p.id=$1`,
    [productId],
  );
  if (!product) throw new Error("Produktet findes ikke eller tilhører ikke et godkendt program");
  const profile = await getActiveProfile();
  const project = await one<any>(
    `INSERT INTO video_projects (product_id, profile_id, status, stage) VALUES ($1,$2,'PENDING','SCRIPT') RETURNING id`,
    [product.id, profile.id],
  );
  await ensureAffiliateLink(project!.id, product);
  await enqueue("content.script", { projectId: project!.id }, { idempotencyKey: `script:${project!.id}:1`, videoProjectId: project!.id, productId });
  return project!.id as number;
}

async function ensureAffiliateLink(projectId: number, product: any) {
  const s = await getSettings();
  const program = product.program_id ? await one<any>("SELECT * FROM affiliate_programs WHERE id=$1", [product.program_id]) : null;
  const subId = `v${projectId}`;
  const target = buildTrackedUrl({
    affiliateUrl: product.manual_affiliate_url || product.affiliate_url,
    productUrl: product.product_url,
    deeplinkTemplate: program?.deeplink_template ?? null,
    subIdParam: s.partnerads_subid_param,
    subId,
  });
  const code = randomToken(5).replace(/[-_]/g, "x");
  const link = await one<any>(
    `INSERT INTO affiliate_links (product_id, video_project_id, code, sub_id, target_url) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [product.id, projectId, code, subId, target ?? product.product_url ?? program?.program_url ?? ""],
  );
  await query("UPDATE video_projects SET affiliate_link_id=$2 WHERE id=$1", [projectId, link!.id]);
  if (!target) {
    await log("warn", "content", `Projekt ${projectId}: intet Partner-Ads tracking-link (mangler feed-link eller deeplink-skabelon). Klik spores kun internt.`);
  }
}

export async function writeScript(projectId: number) {
  const project = await one<any>(
    `SELECT vp.*, p.name, p.brand, p.merchant, p.price, p.old_price, p.category, p.description
     FROM video_projects vp JOIN products p ON p.id=vp.product_id WHERE vp.id=$1`,
    [projectId],
  );
  if (!project) throw new Error("Projekt findes ikke");
  const profile = await getActiveProfile();
  const last = await one<{ v: number }>("SELECT COALESCE(max(version),0) AS v FROM video_scripts WHERE video_project_id=$1", [projectId]);
  const version = Number(last?.v ?? 0) + 1;
  const script = generateScript(
    { id: project.product_id, name: project.name, brand: project.brand, merchant: project.merchant, price: project.price, old_price: project.old_price, category: project.category, description: project.description },
    profile,
    { variant: version, slotIso: project.slot_at ? new Date(project.slot_at).toISOString() : String(projectId) },
  );
  await query(
    `INSERT INTO video_scripts (video_project_id, version, hook, hook_style, body, cta, full_text, subtitles_srt, camera_angle, presentation_style, video_prompt)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (video_project_id, version) DO NOTHING`,
    [projectId, version, script.hook, script.hook_style, script.body, script.cta, script.full_text, script.subtitles_srt, script.camera_angle, script.presentation_style, script.video_prompt],
  );
  await query(
    `UPDATE video_projects SET title=$2, hook=$3, cta=$4, caption=$5, hashtags=$6, video_prompt=$7, stage='VOICE', status='PENDING', updated_at=now() WHERE id=$1`,
    [projectId, script.title, script.hook, script.cta, script.caption, script.hashtags, script.video_prompt],
  );
  // Undertekster som asset
  await query(
    `INSERT INTO video_assets (video_project_id, kind, url, mime_type, source) VALUES ($1,'subtitles',$2,'application/x-subrip','generator')`,
    [projectId, `data:application/x-subrip;base64,${Buffer.from(script.subtitles_srt).toString("base64")}`],
  );
  await enqueue("content.voice", { projectId }, { idempotencyKey: `voice:${projectId}:${version}`, videoProjectId: projectId });
  return { version, hook: script.hook };
}

/** Dansk voiceover via Hugging Face (gratis). Parkeres hvis gratis-vagten siger nej – genoptages automatisk. */
export async function makeVoiceover(projectId: number) {
  const script = await one<any>("SELECT * FROM video_scripts WHERE video_project_id=$1 ORDER BY version DESC LIMIT 1", [projectId]);
  if (!script) throw new Error("Intet manuskript");
  const existing = await one<any>("SELECT id FROM video_assets WHERE video_project_id=$1 AND kind='audio' AND source=$2", [projectId, `hf-tts:v${script.version}`]);
  if (!existing) {
    await query("UPDATE video_projects SET stage='VOICE', status='PROCESSING', updated_at=now() WHERE id=$1", [projectId]);
    let parts: Uint8Array[];
    try {
      parts = await hfVoice(script.full_text, projectId);
    } catch (e) {
      if (!(e instanceof ParkError)) throw e;
      // Ingen gratis stemme lige nu → videoen laves med undertekster uden voiceover i stedet for at vente.
      await log("info", "content", `Projekt ${projectId}: ${e.message} – fortsætter uden voiceover`);
      await query("UPDATE video_projects SET stage='VIDEO', status='PENDING', updated_at=now() WHERE id=$1", [projectId]);
      await enqueue("video.generate", { projectId }, { idempotencyKey: `gen:${projectId}:${script.version}`, videoProjectId: projectId, maxAttempts: 2 });
      return { voice: "skipped" };
    }
    const audio = await concatAudio(parts);
    const media = await saveMedia(audio.bytes, { kind: "audio", mime: "audio/mp4", projectId });
    await query(
      `INSERT INTO video_assets (video_project_id, kind, url, media_id, mime_type, size_bytes, duration_s, source) VALUES ($1,'audio',$2,$3,'audio/mp4',$4,$5,$6)`,
      [projectId, media.url, media.id, media.size, audio.duration, `hf-tts:v${script.version}`],
    );
  }
  await query("UPDATE video_projects SET stage='VIDEO', status='PENDING', updated_at=now() WHERE id=$1", [projectId]);
  await enqueue("video.generate", { projectId }, { idempotencyKey: `gen:${projectId}:${script.version}`, videoProjectId: projectId, maxAttempts: 2 });
  return { voice: existing ? "exists" : "ok" };
}
