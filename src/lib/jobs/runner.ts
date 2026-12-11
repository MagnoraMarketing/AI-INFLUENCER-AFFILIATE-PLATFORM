import { claimNext, complete, fail, park, recoverStale, Job } from "./engine";
import { handlers } from "./handlers";
import { ParkError } from "./errors";
import { log } from "../logger";
import { getSetting } from "../settings";

/**
 * Behandler jobs indtil tidsbudgettet er brugt. Holder aldrig processer åbne
 * mens fal.ai/TikTok arbejder – lange operationer splittes i flere jobs.
 */
export async function runJobs(opts: { types?: string[]; budgetMs?: number; maxJobs?: number } = {}) {
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const maxJobs = opts.maxJobs ?? 25;
  await recoverStale();
  const emergency = await getSetting("emergency_stop");
  const processed: { id: number; type: string; outcome: string }[] = [];

  while (Date.now() - started < budget && processed.length < maxJobs) {
    const job = await claimNext(opts.types ?? null);
    if (!job) break;
    const handler = handlers[job.type];
    if (!handler) {
      await fail(job, new Error(`Ukendt jobtype ${job.type}`), { retryable: false });
      processed.push({ id: job.id, type: job.type, outcome: "FAILED" });
      continue;
    }
    if (emergency && handler.respectsEmergencyStop) {
      await park(job, "BLOCKED", "Nødstop er aktiveret");
      processed.push({ id: job.id, type: job.type, outcome: "BLOCKED" });
      continue;
    }
    try {
      const result = await handler.run(job as Job);
      await complete(job, result ?? null);
      processed.push({ id: job.id, type: job.type, outcome: "COMPLETED" });
    } catch (e) {
      if (e instanceof ParkError) {
        await park(job, e.status, e.message);
        await log("info", `job:${job.type}`, `Job ${job.id} → ${e.status}: ${e.message}`);
        processed.push({ id: job.id, type: job.type, outcome: e.status });
      } else {
        await fail(job, e, { retryable: handler.retryable !== false });
        processed.push({ id: job.id, type: job.type, outcome: "ERROR" });
      }
    }
  }
  return { processed, ms: Date.now() - started };
}
