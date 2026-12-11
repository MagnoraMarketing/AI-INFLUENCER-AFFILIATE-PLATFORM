import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { setDbDriver } from "@/lib/db";

export async function freshDb() {
  const pg = new PGlite();
  setDbDriver(async (text, params = []) => {
    if (!params.length && /;\s*\S/.test(text)) {
      const res = await pg.exec(text);
      return (res.at(-1)?.rows ?? []) as any[];
    }
    const res = await pg.query(text, params as any[]);
    return res.rows as any[];
  });
  const dir = path.join(__dirname, "..", "db", "migrations");
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  }
  process.env.APP_SECRET = "test-secret-test-secret-test-secret-1234";
  return pg;
}
