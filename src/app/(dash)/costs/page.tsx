import { Page, Card, Badge, usd } from "@/components/ui";
import { row, rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";

const SERVICES = [
  ["Vercel (Hobby)", "Gratis", "Hosting, Functions og Cron. Hobby: cron højst 1×/døgn pr. job (vi bruger 6 jobs). Ingen auto-opgradering.", "YES"],
  ["Neon Postgres (Free)", "Gratis", "0,5 GB lagring pr. projekt. Vælg Free-planen ved oprettelse i Vercel Marketplace.", "YES"],
  ["fal.ai", "Betalt pr. brug", "Kun gratis credits må bruges. Teknisk blokeret uden verificeret gratis adgang.", "WAITING_FOR_APPROVAL"],
  ["Cloudflare R2", "Gratis kvote (10 GB, ingen egress)", "Kræver Cloudflare-konto med betalingskort registreret – kræver godkendelse. Valgfri.", "WAITING_FOR_APPROVAL"],
  ["ElevenLabs (Free)", "Gratis 10.000 tegn/md.", "Bruges kun på gratis-tier, som ikke kan købe ekstra tegn.", "YES"],
  ["TikTok Content Posting API", "Gratis", "Kræver app-audit for offentlige opslag.", "YES"],
  ["Partner-Ads", "Gratis", "XML-API med personlig nøgle.", "YES"],
];

export default async function Costs() {
  const t = await row<any>(`SELECT
    (SELECT COALESCE(sum(estimated_cost_usd),0) FROM video_generations WHERE submitted_at IS NOT NULL) AS free_used,
    (SELECT count(*) FROM video_generations WHERE submitted_at IS NOT NULL) AS gens,
    (SELECT count(*) FROM fal_usage_logs WHERE action='GUARD_BLOCK') AS blocks`);
  const perProject = await rows<any>(
    `SELECT vp.id, p.name, vp.production_cost_usd FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id WHERE vp.production_cost_usd > 0 ORDER BY vp.id DESC LIMIT 30`,
  );
  const cfg = configStatus();
  return (
    <Page title="Cost Management" sub="Mål: 0 kr. i uautoriseret forbrug">
      <div className="grid g3">
        <div className="card stat"><div className="label">Betalt forbrug</div><div className="value">0 kr.</div><div className="hint">budgetspærre = 0, kan ikke hæves fra UI</div></div>
        <div className="card stat"><div className="label">Gratis credits brugt (est.)</div><div className="value">{usd(t?.free_used ?? 0, 2)}</div><div className="hint">{t?.gens ?? 0} genereringer</div></div>
        <div className="card stat"><div className="label">Blokerede forsøg</div><div className="value">{t?.blocks ?? 0}</div></div>
      </div>
      <Card title="Tjenester og priser">
        <table>
          <thead><tr><th>Tjeneste</th><th>Pris</th><th>Bemærkning</th><th>Status</th></tr></thead>
          <tbody>{SERVICES.map(([n, p, note, st]) => <tr key={n}><td>{n}</td><td>{p}</td><td className="small">{note}</td><td><Badge s={st} /></td></tr>)}</tbody>
        </table>
        <p className="small muted">R2 er {cfg.r2 ? "konfigureret" : "ikke konfigureret – videoer gemmes som fal.ai-URL'er (midlertidige)"}.</p>
      </Card>
      <Card title="Produktionsomkostning pr. video (gratis credits)">
        <table><thead><tr><th>Projekt</th><th className="num">Est. USD</th></tr></thead>
          <tbody>{perProject.map((p) => <tr key={p.id}><td>#{p.id} {p.name}</td><td className="num">{usd(p.production_cost_usd)}</td></tr>)}</tbody></table>
        {!perProject.length ? <p className="muted small">Ingen endnu.</p> : null}
      </Card>
    </Page>
  );
}
