import { Page, Card, Badge } from "@/components/ui";
import { row } from "@/lib/safe";

const SERVICES = [
  ["Vercel (Hobby)", "Gratis", "Hosting, Functions og Cron. Hobby: cron højst 1×/døgn pr. job (vi bruger 6 jobs). Ingen auto-opgradering.", "YES"],
  ["Neon Postgres (Free)", "Gratis", "0,5 GB lagring pr. projekt. Vælg Free-planen ved oprettelse i Vercel Marketplace.", "YES"],
  ["Hugging Face ZeroGPU (Free)", "Gratis", "Wan 2.2 video, Chatterbox dansk stemme, FLUX billede. Gratis daglig GPU-kvote; spærret hvis kontoen kan betale.", "YES"],
  ["Medielagring", "Gratis", "Videoer gemmes i Neon-databasen og slettes 7 dage efter publicering.", "YES"],
  ["TikTok Content Posting API", "Gratis", "Kræver app-audit for offentlige opslag.", "YES"],
  ["Partner-Ads", "Gratis", "XML-API med personlig nøgle.", "YES"],
];

export default async function Costs() {
  const t = await row<any>(`SELECT
    (SELECT count(*) FROM generation_logs WHERE action='RESULT') AS gens,
    (SELECT count(*) FROM generation_logs WHERE action='BLOCK') AS blocks,
    (SELECT COALESCE(sum(size_bytes),0) FROM media_files) AS media_bytes`);
  return (
    <Page title="Cost Management" sub="Mål: 0 kr. i uautoriseret forbrug">
      <div className="grid g3">
        <div className="card stat"><div className="label">Betalt forbrug</div><div className="value">0 kr.</div><div className="hint">budgetspærre = 0, kan ikke hæves fra UI</div></div>
        <div className="card stat"><div className="label">Gratis AI-kald</div><div className="value">{t?.gens ?? 0}</div><div className="hint">0 kr. – Hugging Face ZeroGPU · {(Number(t?.media_bytes ?? 0) / 1e6).toFixed(0)} MB medier i databasen</div></div>
        <div className="card stat"><div className="label">Blokerede forsøg</div><div className="value">{t?.blocks ?? 0}</div></div>
      </div>
      <Card title="Tjenester og priser">
        <table>
          <thead><tr><th>Tjeneste</th><th>Pris</th><th>Bemærkning</th><th>Status</th></tr></thead>
          <tbody>{SERVICES.map(([n, p, note, st]) => <tr key={n}><td>{n}</td><td>{p}</td><td className="small">{note}</td><td><Badge s={st} /></td></tr>)}</tbody>
        </table>
      </Card>
    </Page>
  );
}
