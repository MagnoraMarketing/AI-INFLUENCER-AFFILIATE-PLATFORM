import { Page, Card, Badge } from "@/components/ui";
import { rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { cancelJobAction, retryJobAction, runCronTask, runPendingJobs, saveSettings } from "../../actions";

export default async function System({ searchParams }: { searchParams: Promise<{ msg?: string; level?: string; status?: string; migrated?: string; error?: string }> }) {
  const { msg, level = "", status = "", migrated, error } = await searchParams;
  const cfg = configStatus();
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  const logs = await rows<any>("SELECT * FROM system_logs WHERE ($1='' OR level=$1) ORDER BY created_at DESC LIMIT 150", [level]);
  const jobs = await rows<any>(
    "SELECT id, type, status, attempts, max_attempts, error, created_at, started_at, finished_at, run_at, product_id, video_project_id, endpoint_id FROM jobs WHERE ($1='' OR status::text=$1) ORDER BY id DESC LIMIT 100",
    [status],
  );
  const counts = await rows<any>("SELECT status, count(*) c FROM jobs GROUP BY status");
  const migs = await rows<any>("SELECT * FROM schema_migrations ORDER BY version");
  return (
    <Page title="System Logs" sub="Jobs, cron, logs, konfiguration" msg={msg ?? (migrated ? "Migreringer kørt" : error)}>
      <div className="grid g3">
        <Card title="Konfiguration (kun ja/nej – værdier vises aldrig)">
          <div className="kv">{Object.entries(cfg).flatMap(([k, v]) => [<div key={k}>{k}</div>, <div key={`${k}v`}><Badge s={v ? "OK" : "NO"} /></div>])}</div>
        </Card>
        <Card title="Database">
          <form action="/api/admin/migrate" method="post"><button className="primary">Kør migreringer</button></form>
          <ul className="small">{migs.map((m) => <li key={m.version}>{m.version} – {formatCph(m.applied_at)}</li>)}</ul>
        </Card>
        <Card title="Cron (Vercel)">
          <ul className="small">
            <li>/api/cron/daily – 05:00 UTC</li>
            <li>/api/cron/publish – 07, 08, 15, 16 UTC</li>
            <li>/api/cron/analytics – 21:30 UTC</li>
          </ul>
          <div className="row">
            {["daily", "publish", "analytics"].map((t) => (
              <form key={t} action={runCronTask}><input type="hidden" name="task" value={t} /><input type="hidden" name="back" value="/system" /><button>{t}</button></form>
            ))}
            <form action={runPendingJobs}><input type="hidden" name="back" value="/system" /><button>Kør ventende jobs</button></form>
          </div>
        </Card>
      </div>
      <Card title="Voiceover og indhold">
        <form action={saveSettings} className="grid g4">
          <input type="hidden" name="_keys" value="tts_enabled,tts_voice_id,tts_model_id,videos_per_day" />
          <input type="hidden" name="back" value="/system" />
          <div><label className="row"><input type="checkbox" name="tts_enabled" defaultChecked={s.tts_enabled} /> ElevenLabs (kun gratis-tier)</label></div>
          <div><label>Stemme-ID</label><input name="tts_voice_id" defaultValue={s.tts_voice_id} /></div>
          <div><label>Model</label><input name="tts_model_id" defaultValue={s.tts_model_id} /></div>
          <div><label>Videoer pr. dag</label><input name="videos_per_day" type="number" min={1} max={4} defaultValue={s.videos_per_day} /></div>
          <div><button className="primary">Gem</button></div>
        </form>
      </Card>
      <Card title="Jobs" right={<span className="small">{counts.map((c) => <span key={c.status} style={{ marginLeft: 6 }}><Badge s={c.status} /> {c.c}</span>)}</span>}>
        <form className="row" style={{ marginBottom: 8 }}>
          <select name="status" defaultValue={status} style={{ maxWidth: 260 }}>
            <option value="">Alle statusser</option>
            {["PENDING", "PROCESSING", "COMPLETED", "FAILED", "WAITING_FOR_FREE_GENERATION", "BLOCKED", "WAITING_FOR_APPROVAL"].map((x) => <option key={x}>{x}</option>)}
          </select>
          <button>Filtrér</button>
        </form>
        <table>
          <thead><tr><th>ID</th><th>Type</th><th>Status</th><th>Forsøg</th><th>Oprettet</th><th>Start</th><th>Slut</th><th>Relation</th><th>Fejl</th><th></th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td>{j.id}</td><td className="mono">{j.type}</td><td><Badge s={j.status} /></td><td>{j.attempts}/{j.max_attempts}</td>
                <td className="small">{formatCph(j.created_at)}</td><td className="small">{formatCph(j.started_at)}</td><td className="small">{formatCph(j.finished_at)}</td>
                <td className="small">{j.product_id ? `produkt ${j.product_id} ` : ""}{j.video_project_id ? <a href={`/studio?project=${j.video_project_id}`}>video {j.video_project_id}</a> : ""}{j.endpoint_id ? ` ${j.endpoint_id}` : ""}</td>
                <td className="small" style={{ maxWidth: 360 }}>{j.error}</td>
                <td className="row">
                  {["FAILED", "BLOCKED", "WAITING_FOR_FREE_GENERATION"].includes(j.status) ? <form action={retryJobAction}><input type="hidden" name="id" value={j.id} /><button>Prøv igen</button></form> : null}
                  {["PENDING", "WAITING_FOR_FREE_GENERATION", "BLOCKED"].includes(j.status) ? <form action={cancelJobAction}><input type="hidden" name="id" value={j.id} /><button>Annullér</button></form> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Logs">
        <form className="row" style={{ marginBottom: 8 }}>
          <select name="level" defaultValue={level} style={{ maxWidth: 160 }}><option value="">Alle</option>{["info", "warn", "error"].map((l) => <option key={l}>{l}</option>)}</select>
          <button>Filtrér</button>
        </form>
        <table>
          <thead><tr><th>Tid</th><th>Niveau</th><th>Kilde</th><th>Besked</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={l.id}><td className="small">{formatCph(l.created_at)}</td><td><Badge s={l.level === "error" ? "FAILED" : l.level === "warn" ? "UNKNOWN" : "OK"} /></td><td className="mono">{l.source}</td><td className="small">{l.message}</td></tr>)}</tbody>
        </table>
      </Card>
    </Page>
  );
}
