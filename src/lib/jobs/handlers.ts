import type { Job } from "./engine";
import { ParkError } from "./errors";
import { query } from "../db";
import { importFeed, importPartnerAdsClicks, importSalesReport, syncPrograms } from "../pipeline/partnerads";
import { rankAllProducts } from "../pipeline/products";
import { makeVoiceover, planUpcomingSlots, writeScript } from "../pipeline/content";
import { composeAndQueuePublish, finalizeGeneration, pollGenerations, startGeneration } from "../pipeline/video";
import { checkPublishStatuses, publishDue, refreshTikTokMetrics } from "../pipeline/publish";
import { checkFreeAccess, refreshPrices } from "../fal/protection";
import { getSettings } from "../settings";

export { ParkError };

export interface Handler {
  run: (job: Job) => Promise<unknown>;
  retryable?: boolean;
  /** Blokeres af nødstop (alt der kan koste penge eller publicere). */
  respectsEmergencyStop?: boolean;
}

export const handlers: Record<string, Handler> = {
  "partnerads.sync_programs": { run: () => syncPrograms() },
  "partnerads.import_feeds": {
    run: async () => {
      const programs = await query<any>("SELECT id FROM affiliate_programs WHERE network='partner-ads' AND is_approved AND is_active AND has_feed");
      const results: any[] = [];
      for (const p of programs) {
        try {
          results.push({ id: p.id, ...(await importFeed(p.id)) });
        } catch (e) {
          results.push({ id: p.id, error: (e as Error).message });
        }
      }
      return results;
    },
  },
  "partnerads.import_feed": { run: (j) => importFeed(Number(j.payload.programId)) },
  "partnerads.import_clicks": { run: () => importPartnerAdsClicks() },
  "partnerads.import_sales": { run: () => importSalesReport() },
  "products.rank": { run: () => rankAllProducts() },
  "content.plan": { run: () => planUpcomingSlots(2) },
  "content.script": { run: (j) => writeScript(Number(j.payload.projectId)) },
  "content.voice": { run: (j) => makeVoiceover(Number(j.payload.projectId)) },
  "fal.check_free_access": {
    run: async () => {
      const prices = await refreshPrices();
      const s = await getSettings();
      const decision = await checkFreeAccess(s.fal_video_endpoint);
      if (decision.allowed) {
        // Gratis adgang verificeret: frigiv ventende genereringer (højst dagens loft håndhæves af vagten igen)
        await query(`UPDATE jobs SET status='PENDING', run_at=now(), error=NULL, finished_at=NULL
                     WHERE type='video.generate' AND status='WAITING_FOR_FREE_GENERATION'`);
      }
      return { prices, decision: { label: decision.label, freeAccess: decision.freeAccess } };
    },
  },
  "video.generate": { run: (j) => startGeneration(Number(j.payload.projectId), j.payload.endpointId), retryable: false, respectsEmergencyStop: true },
  "video.finalize": { run: (j) => finalizeGeneration(Number(j.payload.generationId)) },
  "video.poll": { run: () => pollGenerations() },
  "video.compose": { run: (j) => composeAndQueuePublish(Number(j.payload.projectId)), respectsEmergencyStop: true },
  "tiktok.publish_due": { run: () => publishDue(), respectsEmergencyStop: true },
  "tiktok.check_status": { run: () => checkPublishStatuses() },
  "tiktok.metrics": { run: () => refreshTikTokMetrics() },
};
