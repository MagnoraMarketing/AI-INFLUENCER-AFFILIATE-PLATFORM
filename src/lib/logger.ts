import { query } from "./db";
import { redact, redactString } from "./redact";

export type LogLevel = "debug" | "info" | "warn" | "error";

export async function log(level: LogLevel, source: string, message: string, context?: unknown) {
  const safeMsg = redactString(message).slice(0, 2000);
  const safeCtx = context === undefined ? null : JSON.stringify(redact(context));
  try {
    await query("INSERT INTO system_logs (level, source, message, context) VALUES ($1,$2,$3,$4)", [
      level,
      source,
      safeMsg,
      safeCtx,
    ]);
  } catch {
    // DB unavailable – fall back to stdout (still redacted)
  }
  const line = `[${level}] ${source}: ${safeMsg}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function errMsg(e: unknown): string {
  return redactString(e instanceof Error ? e.message : String(e)).slice(0, 1000);
}
