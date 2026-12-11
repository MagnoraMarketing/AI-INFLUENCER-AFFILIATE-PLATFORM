import { query, Row } from "./db";

/** Læser data til dashboardet; returnerer fallback hvis databasen ikke er klar endnu. */
export async function rows<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    return await query<T>(sql, params);
  } catch {
    return [];
  }
}

export async function row<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await rows<T>(sql, params))[0] ?? null;
}

export async function dbReady(): Promise<{ ok: boolean; error?: string }> {
  try {
    await query("SELECT 1 FROM system_settings LIMIT 1");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
