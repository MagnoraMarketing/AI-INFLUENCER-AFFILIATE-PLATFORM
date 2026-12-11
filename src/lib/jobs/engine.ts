import { query, one, Row } from "../db";
import { log, errMsg } from "../logger";
import { randomToken } from "../crypto";

export type JobStatus =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "WAITING_FOR_FREE_GENERATION"
  | "BLOCKED"
  | "WAITING_FOR_APPROVAL";

export interface Job extends Row {
  id: number;
  type: string;
  status: JobStatus;
  idempotency_key: string | null;
  payload: any;
  attempts: number;
  max_attempts: number;
  product_id: number | null;
  video_project_id: number | null;
  endpoint_id: string | null;
}

export interface EnqueueOptions {
  idempotencyKey?: string;
  productId?: number | null;
  videoProjectId?: number | null;
  endpointId?: string | null;
  maxAttempts?: number;
  runAt?: Date;
  status?: JobStatus;
}

/** Idempotent: samme idempotencyKey giver samme job (opretter ikke dubletter). */
export async function enqueue(type: string, payload: unknown = {}, opts: EnqueueOptions = {}): Promise<Job> {
  const inserted = await query<Job>(
    `INSERT INTO jobs (type, payload, idempotency_key, product_id, video_project_id, endpoint_id, max_attempts, run_at, status)
     VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [
      type,
      JSON.stringify(payload ?? {}),
      opts.idempotencyKey ?? null,
      opts.productId ?? null,
      opts.videoProjectId ?? null,
      opts.endpointId ?? null,
      opts.maxAttempts ?? 3,
      (opts.runAt ?? new Date()).toISOString(),
      opts.status ?? "PENDING",
    ],
  );
  if (inserted[0]) return inserted[0];
  const existing = await one<Job>("SELECT * FROM jobs WHERE idempotency_key = $1", [opts.idempotencyKey]);
  if (!existing) throw new Error("enqueue: konflikt uden eksisterende job");
  return existing;
}

/**
 * Atomisk claim med FOR UPDATE SKIP LOCKED + lease (locked_until).
 * To samtidige Vercel-invokationer kan aldrig få samme job.
 */
export async function claimNext(types: string[] | null, leaseSeconds = 240): Promise<Job | null> {
  const worker = `w_${randomToken(6)}`;
  const rows = await query<Job>(
    `UPDATE jobs SET status='PROCESSING', locked_by=$1, locked_until=now() + ($2 || ' seconds')::interval,
            started_at=COALESCE(started_at, now()), attempts = attempts + 1
     WHERE id = (
       SELECT id FROM jobs
       WHERE status='PENDING' AND run_at <= now() AND ($3::text[] IS NULL OR type = ANY($3::text[]))
       ORDER BY run_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     RETURNING *`,
    [worker, String(leaseSeconds), types],
  );
  return rows[0] ?? null;
}

export async function complete(job: Job, result: unknown = null) {
  await query(
    `UPDATE jobs SET status='COMPLETED', result=$2::jsonb, finished_at=now(), locked_by=NULL, locked_until=NULL, error=NULL
     WHERE id=$1 AND status='PROCESSING'`,
    [job.id, JSON.stringify(result)],
  );
}

/** Sæt et job i en "parkeret" status (BLOCKED, WAITING_FOR_FREE_GENERATION, WAITING_FOR_APPROVAL). */
export async function park(job: Job, status: JobStatus, reason: string) {
  await query(
    `UPDATE jobs SET status=$2, error=$3, locked_by=NULL, locked_until=NULL, finished_at=now() WHERE id=$1`,
    [job.id, status, reason.slice(0, 2000)],
  );
}

/** Eksponentiel backoff; FAILED når max forsøg er nået. */
export async function fail(job: Job, error: unknown, opts: { retryable?: boolean } = {}) {
  const msg = errMsg(error);
  const retryable = opts.retryable !== false && job.attempts < job.max_attempts;
  if (retryable) {
    const delay = Math.min(3600, 60 * 2 ** Math.max(0, job.attempts - 1));
    await query(
      `UPDATE jobs SET status='PENDING', error=$2, locked_by=NULL, locked_until=NULL,
              run_at = now() + ($3 || ' seconds')::interval WHERE id=$1`,
      [job.id, msg, String(delay)],
    );
  } else {
    await query(
      `UPDATE jobs SET status='FAILED', error=$2, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE id=$1`,
      [job.id, msg],
    );
  }
  await log(retryable ? "warn" : "error", `job:${job.type}`, `Job ${job.id} fejlede: ${msg}`, {
    jobId: job.id,
    attempts: job.attempts,
    retryable,
  });
}

/** Timeout-håndtering: jobs hvis lease er udløbet sættes tilbage i køen (eller FAILED). */
export async function recoverStale(): Promise<number> {
  const requeued = await query(
    `UPDATE jobs SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED'::job_status ELSE 'PENDING'::job_status END,
            error = 'Timeout: lease udløb (funktionen blev afbrudt)',
            finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,
            locked_by=NULL, locked_until=NULL
     WHERE status='PROCESSING' AND locked_until < now()
     RETURNING id`,
  );
  if (requeued.length) await log("warn", "jobs", `Genoprettede ${requeued.length} hængende jobs`, { ids: requeued.map((r) => r.id) });
  return requeued.length;
}

export async function retryJob(id: number) {
  await query(
    `UPDATE jobs SET status='PENDING', run_at=now(), error=NULL, finished_at=NULL,
            max_attempts = GREATEST(max_attempts, attempts + 1)
     WHERE id=$1 AND status IN ('FAILED','BLOCKED','WAITING_FOR_FREE_GENERATION')`,
    [id],
  );
}

export async function cancelJob(id: number) {
  await query(
    `UPDATE jobs SET status='FAILED', error='Annulleret manuelt', finished_at=now(), locked_by=NULL, locked_until=NULL
     WHERE id=$1 AND status <> 'COMPLETED'`,
    [id],
  );
}
