import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron";
import { scheduleTask } from "@/lib/jobs/schedule";
import { log, errMsg } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request, ctx: { params: Promise<{ task: string }> }) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
  const { task } = await ctx.params;
  try {
    const result = await scheduleTask(task);
    await log("info", "cron", `Cron ${task}: ${result.processed.length} jobs på ${result.ms} ms`);
    return NextResponse.json({ ok: true, task, ...result });
  } catch (e) {
    await log("error", "cron", `Cron ${task} fejlede: ${errMsg(e)}`);
    return NextResponse.json({ ok: false, error: errMsg(e) }, { status: 500 });
  }
}
