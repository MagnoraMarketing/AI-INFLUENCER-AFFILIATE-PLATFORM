import { enqueue } from "./engine";
import { runJobs } from "./runner";
import { cphDate } from "../time";
import { env } from "../env";

/** Idempotente nøgler pr. dag (eller pr. time) sikrer at et cron-genkald ikke dobler arbejdet. */
export async function scheduleTask(task: string) {
  const day = cphDate();
  const hour = new Date().toISOString().slice(0, 13);
  const q = (type: string, key: string, payload: unknown = {}) => enqueue(type, payload, { idempotencyKey: `${type}:${key}` });

  switch (task) {
    case "daily": {
      // Rækkefølgen styres af run_at (FIFO)
      if (env("PARTNERADS_KEY")) await q("partnerads.sync_programs", day);
      await q("partnerads.import_feeds", day);
      await q("products.rank", day);
      await q("hf.resume", hour);
      await q("content.plan", day);
      if (env("PARTNERADS_KEY")) {
        await q("partnerads.import_clicks", day);
        await q("partnerads.import_sales", day);
      }
      await q("media.purge", day);
      break;
    }
    case "publish": {
      await q("hf.resume", hour);
      await q("tiktok.publish_due", hour);
      await q("tiktok.check_status", hour);
      break;
    }
    case "analytics": {
      await q("tiktok.check_status", `${hour}-a`);
      await q("tiktok.metrics", day);
      if (env("PARTNERADS_KEY")) await q("partnerads.import_clicks", `${day}-pm`);
      await q("products.rank", `${day}-pm`);
      break;
    }
    case "tick":
      await q("hf.resume", hour);
      break;
    default:
      throw new Error(`Ukendt cron-opgave: ${task}`);
  }
  return runJobs({ budgetMs: 270_000 });
}
