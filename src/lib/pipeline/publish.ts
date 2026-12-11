import { query, one } from "../db";
import { fetchBytes } from "../media/store";
import { getSettings } from "../settings";
import { env } from "../env";
import { activeAccount, getAccessToken } from "../tiktok/accounts";
import { fetchPostStatus, initDirectPostFileUpload, queryCreatorInfo, queryVideos, uploadVideo } from "../tiktok/api";
import { log, errMsg } from "../logger";

export function tiktokConfigured() {
  return !!(env("TIKTOK_CLIENT_KEY") && env("TIKTOK_CLIENT_SECRET"));
}

/** Godkendelse af et opslag (krav fra TikToks retningslinjer: brugeren vælger privatliv og bekræfter). */
export async function approvePublishingJob(id: number, opts: {
  privacy_level: string;
  title: string;
  disable_comment: boolean;
  disable_duet: boolean;
  disable_stitch: boolean;
  brand_content_toggle: boolean;
  brand_organic_toggle: boolean;
  scheduled_at?: string | null;
}) {
  const s = await getSettings();
  const privacy = s.tiktok_app_audited ? opts.privacy_level : "SELF_ONLY";
  await query(
    `UPDATE publishing_jobs SET status='PENDING', approved_at=now(), privacy_level=$2, title=$3, disable_comment=$4, disable_duet=$5,
       disable_stitch=$6, brand_content_toggle=$7, brand_organic_toggle=$8, is_aigc=true,
       scheduled_at=COALESCE($9::timestamptz, scheduled_at), error=NULL
     WHERE id=$1 AND status IN ('WAITING_FOR_APPROVAL','FAILED','BLOCKED')`,
    [id, privacy, opts.title.slice(0, 2200), opts.disable_comment, opts.disable_duet, opts.disable_stitch, opts.brand_content_toggle, opts.brand_organic_toggle, opts.scheduled_at || null],
  );
}

/** Publicerer godkendte opslag hvis tidspunkt er nået. Låses atomisk mod dobbelt-publicering. */
export async function publishDue() {
  const s = await getSettings();
  if (s.emergency_stop) return { skipped: "Nødstop" };
  if (!tiktokConfigured()) return { skipped: "TikTok ikke konfigureret" };
  const out: any[] = [];
  for (let i = 0; i < 3; i++) {
    const job = await one<any>(
      `UPDATE publishing_jobs SET status='PROCESSING', started_at=now(), attempts=attempts+1
       WHERE id = (SELECT id FROM publishing_jobs WHERE status='PENDING' AND approved_at IS NOT NULL AND scheduled_at <= now() + interval '5 minutes'
                   AND publish_id IS NULL ORDER BY scheduled_at FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING *`,
    );
    if (!job) break;
    try {
      out.push(await publishOne(job));
    } catch (e) {
      const retry = job.attempts < 3 && !/privacy|audit|unaudited|spam|scope/i.test(errMsg(e));
      await query(
        `UPDATE publishing_jobs SET status=$2::job_status, error=$3, finished_at=CASE WHEN $2='FAILED' THEN now() END,
           scheduled_at = CASE WHEN $2='PENDING' THEN now() + interval '30 minutes' ELSE scheduled_at END WHERE id=$1`,
        [job.id, retry ? "PENDING" : "FAILED", errMsg(e)],
      );
      await log("error", "tiktok", `Publicering ${job.id} fejlede: ${errMsg(e)}`);
      out.push({ id: job.id, error: errMsg(e) });
    }
  }
  return { published: out };
}

async function publishOne(job: any) {
  const s = await getSettings();
  const account = await activeAccount();
  if (!account) throw new Error("Ingen TikTok-konto forbundet");
  const token = await getAccessToken(account);
  const creator = await queryCreatorInfo(token);
  await query("UPDATE tiktok_accounts SET creator_info=$2::jsonb WHERE id=$1", [account.id, JSON.stringify(creator)]);
  let privacy = s.tiktok_app_audited ? job.privacy_level : "SELF_ONLY";
  if (!creator.privacy_level_options?.includes(privacy)) {
    if (creator.privacy_level_options?.includes("SELF_ONLY")) privacy = "SELF_ONLY";
    else throw new Error(`Privacy ${privacy} ikke tilladt for kontoen (${creator.privacy_level_options?.join(", ")})`);
  }
  const final = await one<any>(
    `SELECT * FROM video_assets WHERE video_project_id=$1 AND kind IN ('final','video') ORDER BY (kind='final') DESC, id DESC LIMIT 1`,
    [job.video_project_id],
  );
  if (!final) throw new Error("Ingen færdig video");
  const data = (await fetchBytes(final.url)).bytes;
  const init = await initDirectPostFileUpload(
    token,
    {
      title: job.title ?? "",
      privacy_level: privacy,
      disable_comment: job.disable_comment || creator.comment_disabled,
      disable_duet: job.disable_duet || creator.duet_disabled,
      disable_stitch: job.disable_stitch || creator.stitch_disabled,
      video_cover_timestamp_ms: 1000,
      brand_content_toggle: job.brand_content_toggle,
      brand_organic_toggle: job.brand_organic_toggle,
      is_aigc: true,
    },
    data.byteLength,
  );
  await query(
    `UPDATE publishing_jobs SET publish_id=$2, tiktok_status='PROCESSING_UPLOAD', tiktok_account_id=$3, privacy_level=$4 WHERE id=$1`,
    [job.id, init.publish_id, account.id, privacy],
  );
  await uploadVideo(init.upload_url, data);
  await log("info", "tiktok", `Video uploadet til TikTok (job ${job.id}, privacy ${privacy}). Afventer bekræftelse.`);
  return { id: job.id, publish_id: init.publish_id, privacy };
}

/** Publicering rapporteres først som gennemført når TikTok svarer PUBLISH_COMPLETE. */
export async function checkPublishStatuses() {
  const jobs = await query<any>(`SELECT * FROM publishing_jobs WHERE status='PROCESSING' AND publish_id IS NOT NULL ORDER BY started_at LIMIT 20`);
  if (!jobs.length) return { checked: 0 };
  const account = await activeAccount();
  if (!account) return { checked: 0, error: "Ingen konto" };
  const token = await getAccessToken(account);
  const out: any[] = [];
  for (const job of jobs) {
    try {
      const st = await fetchPostStatus(token, job.publish_id);
      await query("UPDATE publishing_jobs SET tiktok_status=$2 WHERE id=$1", [job.id, st.status]);
      if (st.status === "PUBLISH_COMPLETE") {
        const videoId = st.publicaly_available_post_id?.[0] ? String(st.publicaly_available_post_id[0]) : null;
        await query(`UPDATE publishing_jobs SET status='COMPLETED', finished_at=now(), error=NULL WHERE id=$1`, [job.id]);
        await query(
          `INSERT INTO tiktok_posts (publishing_job_id, video_project_id, tiktok_account_id, tiktok_video_id, publish_id, confirmed_at)
           VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (publish_id) DO NOTHING`,
          [job.id, job.video_project_id, job.tiktok_account_id, videoId, job.publish_id],
        );
        await query(`UPDATE video_projects SET stage='PUBLISHED', status='COMPLETED', updated_at=now() WHERE id=$1`, [job.video_project_id]);
        // Spar databaseplads: store mediefiler slettes 7 dage efter bekræftet publicering (thumbnail beholdes)
        await query(
          `UPDATE media_files SET expires_at = now() + interval '7 days' WHERE video_project_id=$1 AND kind IN ('clip','audio','final') AND expires_at IS NULL`,
          [job.video_project_id],
        );
        await log("info", "tiktok", `TikTok bekræftede publicering (job ${job.id})`);
      } else if (st.status === "FAILED") {
        await query(`UPDATE publishing_jobs SET status='FAILED', error=$2, finished_at=now() WHERE id=$1`, [job.id, `TikTok: ${st.fail_reason ?? "ukendt"}`]);
      } else if (Date.now() - new Date(job.started_at).getTime() > 24 * 3600_000) {
        await query(`UPDATE publishing_jobs SET status='FAILED', error='Ingen bekræftelse fra TikTok inden for 24 timer', finished_at=now() WHERE id=$1`, [job.id]);
      }
      out.push({ id: job.id, status: st.status });
    } catch (e) {
      out.push({ id: job.id, error: errMsg(e) });
    }
  }
  return { checked: out.length, out };
}

export async function refreshTikTokMetrics() {
  const account = await activeAccount();
  if (!account) return { skipped: "Ingen konto" };
  const posts = await query<any>(`SELECT id, tiktok_video_id FROM tiktok_posts WHERE tiktok_video_id IS NOT NULL ORDER BY created_at DESC LIMIT 100`);
  if (!posts.length) return { updated: 0 };
  const token = await getAccessToken(account);
  let updated = 0;
  for (let i = 0; i < posts.length; i += 20) {
    const ids = posts.slice(i, i + 20).map((p) => p.tiktok_video_id);
    const data = await queryVideos(token, ids);
    for (const v of data.videos ?? []) {
      await query(
        `UPDATE tiktok_posts SET view_count=$2, like_count=$3, comment_count=$4, share_count=$5, share_url=COALESCE($6, share_url), metrics_updated_at=now()
         WHERE tiktok_video_id=$1`,
        [String(v.id), v.view_count ?? null, v.like_count ?? null, v.comment_count ?? null, v.share_count ?? null, v.share_url ?? null],
      );
      updated++;
    }
  }
  return { updated };
}
