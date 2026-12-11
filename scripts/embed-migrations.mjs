// Genererer src/lib/migrations.generated.ts fra db/migrations/*.sql (så Vercel Functions ikke skal læse filer).
import fs from "node:fs";
import path from "node:path";
const dir = path.join(process.cwd(), "db", "migrations");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const body = files.map((f) => `  { version: ${JSON.stringify(f)}, sql: ${JSON.stringify(fs.readFileSync(path.join(dir, f), "utf8"))} },`).join("\n");
fs.writeFileSync(
  path.join(process.cwd(), "src", "lib", "migrations.generated.ts"),
  `// AUTO-GENERERET af scripts/embed-migrations.mjs – redigér db/migrations/*.sql i stedet.\nexport const MIGRATIONS: { version: string; sql: string }[] = [\n${body}\n];\n`,
);
console.log(`[embed-migrations] ${files.length} migreringer indlejret`);
