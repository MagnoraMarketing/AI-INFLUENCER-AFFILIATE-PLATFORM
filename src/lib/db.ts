import { neon, Pool } from "@neondatabase/serverless";

export type Row = Record<string, any>;
export type QueryFn = (text: string, params?: unknown[]) => Promise<Row[]>;

let driver: QueryFn | null = null;

/** Override the driver (used by tests with an in-process Postgres). */
export function setDbDriver(fn: QueryFn | null) {
  driver = fn;
}

function defaultDriver(): QueryFn {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL er ikke sat – forbind Neon via Vercel Marketplace.");
  const sql = neon(url);
  return async (text, params = []) => (await sql.query(text, params as any[])) as Row[];
}

export async function query<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  if (!driver) driver = defaultDriver();
  return (await driver(text, params)) as T[];
}

export async function one<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Run a multi-statement SQL script (migrations). Uses a WebSocket pool. */
export async function execScript(sqlText: string): Promise<void> {
  if (driver) {
    await driver(sqlText);
    return;
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query(sqlText);
  } finally {
    await pool.end();
  }
}

export function dbConfigured(): boolean {
  return !!driver || !!process.env.DATABASE_URL;
}
