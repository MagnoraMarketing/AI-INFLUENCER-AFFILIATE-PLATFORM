export const TZ = "Europe/Copenhagen";

function offsetMinutes(at: Date): number {
  const s = at.toLocaleString("en-US", { timeZone: TZ, timeZoneName: "shortOffset" });
  const m = s.match(/GMT([+-])(\d+)(?::(\d+))?/);
  if (!m) return 60;
  const v = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? -v : v;
}

/** Dato i København som YYYY-MM-DD. */
export function cphDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Konverterer lokal København-tid (dato + HH:MM) til et absolut tidspunkt (håndterer sommertid). */
export function cphToUtc(dateStr: string, hhmm: string): Date {
  const guess = new Date(`${dateStr}T${hhmm}:00Z`);
  let off = offsetMinutes(guess);
  let utc = new Date(guess.getTime() - off * 60_000);
  const off2 = offsetMinutes(utc);
  if (off2 !== off) utc = new Date(guess.getTime() - off2 * 60_000);
  return utc;
}

export function formatCph(d: Date | string | null | undefined, withTime = true): string {
  if (!d) return "–";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("da-DK", {
    timeZone: TZ,
    dateStyle: "short",
    ...(withTime ? { timeStyle: "short" } : {}),
  }).format(date);
}
