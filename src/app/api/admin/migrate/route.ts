import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { runMigrations } from "@/lib/migrate";
import { errMsg, log } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Ikke autoriseret" }, { status: 401 });
  try {
    const applied = await runMigrations();
    await log("info", "migrate", `Migreringer kørt: ${applied.join(", ")}`);
    return NextResponse.redirect(new URL("/system?migrated=1", req.url), 303);
  } catch (e) {
    return NextResponse.redirect(new URL(`/system?error=${encodeURIComponent(errMsg(e))}`, req.url), 303);
  }
}
