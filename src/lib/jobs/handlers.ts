import type { Job } from "./engine";
import { ParkError } from "./errors";
import { query } from "../db";
import { importProducts, importPartnerAdsClicks, importSalesReport, syncPrograms } from "../pipeline/partnerads";
import { rankAllProducts } from "../pipeline/products";
import { makeVoiceover, planUpcomingSlots, writeScript } from "../pipeline/content";
import { composeAndQueuePublish, startGeneration } from "../pipeline/video";
import { checkPublishStatuses, publishDue, refreshTikTokMetrics } from "../pipeline/publish";
import { getSettings, setSetting } from "../settings";
import { checkHf } from "../hf/service";
import { purgeExpiredMedia } from "../media/store";

export { ParkError };

export interface Handler {
  run: (job: Job) => Promise<unknown>;
  retryable?: boolean;
  /** Blokeres af nødstop (alt der kan koste penge eller publicere). */
  respectsEmergencyStop?: boolean;
  /** Mindste resterende tid (ms) i funktionen før jobbet må startes. */
  minMs?: number;
}

export const handlers: Record<string, Handler> = {
  "partnerads.sync_programs": { run: () => syncPrograms() },
  "partnerads.import_feeds": {
    run: async () => {
      const programs = await query<any>("SELECT id FROM affiliate_programs WHERE network='partner-ads' AND is_approved AND is_active AND (has_feed OR catalog_url IS NOT NULL)");
      const results: any[] = [];
      for (const p of programs) {
        try {
          results.push({ id: p.id, ...(await importProducts(p.id)) });
        } catch (e) {
          results.push({ id: p.id, error: (e as Error).message });
        }
      }
      return results;
    },
  },
  "partnerads.import_feed": { run: (j) => importProducts(Number(j.payload.programId)) },
  "partnerads.import_clicks": { run: () => importPartnerAdsClicks() },
  "partnerads.import_sales": { run: () => importSalesReport() },
  "products.rank": { run: () => rankAllProducts() },
  "content.plan": { run: () => planUpcomingSlots(2) },
  "content.script": { run: (j) => writeScript(Number(j.payload.projectId)) },
  "content.voice": { run: (j) => makeVoiceover(Number(j.payload.projectId)), retryable: true, respectsEmergencyStop: true, minMs: 90_000 },
  /** Genoptager ventende jobs når den gratis kvote er tilbage. */
  "hf.resume": {
    run: async () => {
      const s = await getSettings();
      if (s.hf_quota_wait_until && new Date(s.hf_quota_wait_until).getTime() <= Date.now()) await setSetting("hf_quota_wait_until", null);
      const st = await checkHf();
      {
        // Genoptag ventende videoer: med gratis GPU laves AI-video, ellers en gratis video uden GPU (billede + zoom).
        const r = await query<{ video_project_id: number | null }>(
          `UPDATE jobs SET status='PENDING', run_at=now(), error=NULL, finished_at=NULL, attempts=0
           WHERE type IN ('content.voice','video.generate') AND status IN ('WAITING_FOR_FREE_GENERATION','BLOCKED')
           RETURNING video_project_id`,
        );
        const ids = r.map((x) => x.video_project_id).filter(Boolean);
        if (ids.length) await query("UPDATE video_projects SET status='PROCESSING', error=NULL, updated_at=now() WHERE id = ANY($1)", [ids]);
      }
      return { label: st.label, runsLast24h: st.runsLast24h };
    },
  },
  "video.generate": { run: (j) => startGeneration(Number(j.payload.projectId)), retryable: true, respectsEmergencyStop: true, minMs: 200_000 },
  "video.compose": { run: (j) => composeAndQueuePublish(Number(j.payload.projectId)), minMs: 120_000 },
  "media.purge": { run: async () => ({ deleted: await purgeExpiredMedia() }) },
  "tiktok.publish_due": { run: () => publishDue(), respectsEmergencyStop: true },
  "tiktok.check_status": { run: () => checkPublishStatuses() },
  "tiktok.metrics": { run: () => refreshTikTokMetrics() },
};
