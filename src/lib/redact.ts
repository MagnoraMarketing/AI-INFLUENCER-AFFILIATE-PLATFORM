// Fjerner hemmeligheder fra logkontekst før lagring.
const SENSITIVE = /(key|secret|token|password|authorization|cookie|code_verifier|access|refresh)/i;
const INLINE = [
  /fal_sk_[A-Za-z0-9:_-]+/g,
  /hf_[A-Za-z0-9]{20,}/g,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{32}\b/gi,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/g,
  /Key\s+[A-Za-z0-9:._-]{16,}/g,
  /(act|rft)\.[A-Za-z0-9._-]{10,}/g,
];

export function redactString(s: string): string {
  let out = s;
  for (const re of INLINE) out = out.replace(re, "[REDACTED]");
  return out;
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[…]";
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE.test(k) && typeof v !== "boolean" && typeof v !== "number" ? "[REDACTED]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}
