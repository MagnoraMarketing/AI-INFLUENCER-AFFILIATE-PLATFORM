import { describe, it, expect, beforeAll } from "vitest";
import { freshDb } from "./helpers";
import { enqueue, claimNext, complete, fail, recoverStale, park } from "@/lib/jobs/engine";
import { query, one } from "@/lib/db";

describe("Vercel job engine (Postgres)", () => {
  beforeAll(async () => {
    await freshDb();
  });

  it("idempotency: samme nøgle giver samme job", async () => {
    const a = await enqueue("x.test", { n: 1 }, { idempotencyKey: "k1" });
    const b = await enqueue("x.test", { n: 2 }, { idempotencyKey: "k1" });
    expect(a.id).toBe(b.id);
    const c = await one<any>("SELECT count(*)::int AS c FROM jobs WHERE idempotency_key='k1'");
    expect(c.c).toBe(1);
  });

  it("locking: et job kan kun claimes én gang", async () => {
    await enqueue("x.lock", {}, { idempotencyKey: "lock1" });
    const first = await claimNext(["x.lock"]);
    const second = await claimNext(["x.lock"]);
    expect(first?.status).toBe("PROCESSING");
    expect(first?.attempts).toBe(1);
    expect(second).toBeNull();
    await complete(first!, { ok: true });
    const j = await one<any>("SELECT status, finished_at FROM jobs WHERE id=$1", [first!.id]);
    expect(j.status).toBe("COMPLETED");
    expect(j.finished_at).not.toBeNull();
  });

  it("retry med backoff og FAILED efter max forsøg", async () => {
    await enqueue("x.retry", {}, { idempotencyKey: "r1", maxAttempts: 2 });
    let job = await claimNext(["x.retry"]);
    await fail(job!, new Error("boom 1"));
    let row = await one<any>("SELECT status, run_at > now() AS later FROM jobs WHERE id=$1", [job!.id]);
    expect(row.status).toBe("PENDING");
    expect(row.later).toBe(true);
    await query("UPDATE jobs SET run_at=now() WHERE id=$1", [job!.id]);
    job = await claimNext(["x.retry"]);
    expect(job!.attempts).toBe(2);
    await fail(job!, new Error("boom 2"));
    row = await one<any>("SELECT status, error FROM jobs WHERE id=$1", [job!.id]);
    expect(row.status).toBe("FAILED");
    expect(row.error).toContain("boom 2");
  });

  it("timeout: udløbet lease sættes tilbage i kø", async () => {
    await enqueue("x.stale", {}, { idempotencyKey: "s1" });
    const job = await claimNext(["x.stale"]);
    await query("UPDATE jobs SET locked_until = now() - interval '1 minute' WHERE id=$1", [job!.id]);
    expect(await recoverStale()).toBeGreaterThanOrEqual(1);
    const row = await one<any>("SELECT status FROM jobs WHERE id=$1", [job!.id]);
    expect(row.status).toBe("PENDING");
  });

  it("park: WAITING_FOR_FREE_GENERATION", async () => {
    await enqueue("x.park", {}, { idempotencyKey: "p1" });
    const job = await claimNext(["x.park"]);
    await park(job!, "WAITING_FOR_FREE_GENERATION", "BLOCKED – FREE ACCESS NOT VERIFIED");
    const row = await one<any>("SELECT status, error FROM jobs WHERE id=$1", [job!.id]);
    expect(row.status).toBe("WAITING_FOR_FREE_GENERATION");
  });

  it("migreringer: tabeller og godkendte programmer findes", async () => {
    const tables = await query<any>("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    const names = tables.map((t) => t.table_name);
    for (const t of ["users","influencer_profiles","influencer_assets","products","affiliate_programs","affiliate_links","video_projects","video_scripts","video_generations","video_assets","publishing_schedule","publishing_jobs","tiktok_accounts","tiktok_posts","affiliate_clicks","affiliate_conversions","affiliate_commissions","fal_endpoints","fal_usage_logs","free_credit_snapshots","system_settings","system_logs","jobs"]) {
      expect(names).toContain(t);
    }
    const progs = await query<any>("SELECT merchant FROM affiliate_programs WHERE is_approved");
    expect(progs.length).toBe(11);
    const leads = await query<any>("SELECT name FROM products WHERE is_service");
    expect(leads.length).toBe(4);
    const slots = await query<any>("SELECT slot_time FROM publishing_schedule ORDER BY slot_time");
    expect(slots.map((s) => s.slot_time)).toEqual(["09:00", "17:00"]);
  });

  it("dobbeltgenerering: kun én aktiv generering pr. projekt/endpoint", async () => {
    const vp = await one<any>("INSERT INTO video_projects (status) VALUES ('PENDING') RETURNING id");
    await query("INSERT INTO video_generations (video_project_id, endpoint_id, idempotency_key, status) VALUES ($1,'a/b','g1','PROCESSING')", [vp.id]);
    await expect(
      query("INSERT INTO video_generations (video_project_id, endpoint_id, idempotency_key, status) VALUES ($1,'a/b','g2','PENDING')", [vp.id]),
    ).rejects.toThrow();
  });
});
