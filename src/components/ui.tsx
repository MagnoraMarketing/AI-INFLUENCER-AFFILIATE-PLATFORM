import type { ReactNode } from "react";

export function Page({ title, sub, children, msg }: { title: string; sub?: string; children: ReactNode; msg?: string }) {
  return (
    <>
      <h1>{title}</h1>
      {sub ? <p className="sub">{sub}</p> : null}
      {msg ? <div className="alert a-info">{msg}</div> : null}
      {children}
    </>
  );
}

export function Card({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card">
      {title ? (
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

const STATUS_CLASS: Record<string, string> = {
  COMPLETED: "b-ok", YES: "b-ok", KNOWN: "b-ok", OK: "b-ok", PUBLISH_COMPLETE: "b-ok", READY: "b-ok", actual: "b-ok",
  PENDING: "b-info", PROCESSING: "b-info", PROCESSING_UPLOAD: "b-info", PROCESSING_DOWNLOAD: "b-info",
  WAITING_FOR_APPROVAL: "b-warn", WAITING_FOR_FREE_GENERATION: "b-warn", UNKNOWN: "b-warn", estimate: "b-warn",
  FAILED: "b-bad", BLOCKED: "b-bad", NO: "b-bad", ERROR: "b-bad",
};

export function Badge({ s }: { s: string | null | undefined }) {
  const v = s ?? "–";
  return <span className={`badge ${STATUS_CLASS[v] ?? (v.startsWith("BLOCKED") ? "b-bad" : v.startsWith("ALLOWED") ? "b-ok" : "b-muted")}`}>{v}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}

export const dkk = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "–" : new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK", maximumFractionDigits: 0 }).format(Number(v));
export const usd = (v: number | string | null | undefined, d = 3) =>
  v === null || v === undefined ? "–" : `${Number(v).toFixed(d)} USD`;
export const num = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "–" : new Intl.NumberFormat("da-DK").format(Number(v));
