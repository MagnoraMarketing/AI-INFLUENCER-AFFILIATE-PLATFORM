// Kører SQL-migreringer mod Neon. Bruges i Vercel-build (vercel-build) og manuelt.
import fs from "node:fs/promises";
import path from "node:path";
import { Pool } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] DATABASE_URL ikke sat – springer migrering over.");
  process.exit(0);
}
const dir = path.join(process.cwd(), "db", "migrations");
const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const pool = new Pool({ connectionString: url });
try {
  for (const f of files) {
    const sql = await fs.readFile(path.join(dir, f), "utf8");
    await pool.query(sql);
    await pool.query("INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [f]);
    console.log(`[migrate] ${f} OK`);
  }
} finally {
  await pool.end();
}
