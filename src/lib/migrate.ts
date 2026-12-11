import { execScript, query } from "./db";
import { MIGRATIONS } from "./migrations.generated";

/** Migreringerne er idempotente; de køres altid i rækkefølge og versionen registreres. */
export async function runMigrations() {
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    await execScript(m.sql);
    await query("INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [m.version]);
    applied.push(m.version);
  }
  return applied;
}
