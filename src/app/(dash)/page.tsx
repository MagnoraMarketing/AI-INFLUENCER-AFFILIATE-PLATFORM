import { Page, Stat, Card, Badge, num, dkk, usd } from "@/components/ui";
import { row, rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { toggleEmergencyStop, runCronTask } from "../actions";

export default async function Overview({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const c = await row<any>(`SELECT
    (SELECT count(*) FROM products p JOIN affiliate_programs a ON a.id=p.program_id AND a.is_approved) AS products,
    (SELECT count(*) FROM video_assets WHERE kind IN ('video','final')) AS videos,
    (SELECT count(DISTINCT video_project_id) FROM video_assets WHERE kind IN ('video','final')) AS produced,
    (SELECT count(*) FROM tiktok_posts WHERE confirmed_at IS NOT NULL) AS published,
    (SELECT count(*) FROM publishing_jobs WHERE status IN ('PENDING','WAITING_FOR_APPROVAL') AND scheduled_at > now()) AS scheduled,
    (SELECT count(*) FROM affiliate_clicks WHERE NOT is_bot) AS clicks,
    (SELECT count(*) FROM affiliate_conversions) AS sales,
    (SELECT COALESCE(sum(amount),0) FROM affiliate_commissions WHERE is_actual) AS commission,
    (SELECT count(*) FROM jobs WHERE status='FAILED' AND created_at > now() - interval '24 hours') AS failed24,
    (SELECT count(*) FROM video_projects WHERE status='WAITING_FOR_FREE_GENERATION') AS waiting`);
  const snap = await row<any>("SELECT * FROM free_credit_snapshots ORDER BY created_at DESC LIMIT 1");
  const ep = await row<any>(`SELECT e.* FROM fal_endpoints e WHERE e.endpoint_id = COALESCE((SELECT value#>>'{}' FROM system_settings WHERE key='fal_video_endpoint'), 'fal-ai/kling-video/v2.1/standard/image-to-video')`);
  const stop = await row<any>("SELECT value FROM system_settings WHERE key='emergency_stop'");
  const lastCron = await row<any>("SELECT created_at, message FROM system_logs WHERE source='cron' ORDER BY created_at DESC LIMIT 1");
  const cfg = configStatus();
  const est = ep?.unit_price != null ? Number(ep.unit_price) * Number(ep.expected_units) : null;
  const freeLeft = snap?.free_remaining != null ? Number(snap.free_remaining) : null;
  const gensLeft = freeLeft != null && est ? Math.floor(freeLeft / est) : null;
  const upcoming = await rows<any>(
    `SELECT vp.id, vp.slot_at, vp.status, vp.stage, p.name FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id
     WHERE vp.slot_at > now() - interval '1 hour' ORDER BY vp.slot_at LIMIT 6`,
  );
  return (
    <Page title="Overview" sub="Status for influencer, produkter, videoer og indtjening" msg={msg}>
      <div className="grid g4">
        <Stat label="Importerede produkter" value={num(c?.products ?? 0)} hint="kun godkendte programmer" />
        <Stat label="Producerede videoer" value={num(c?.produced ?? 0)} />
        <Stat label="Publicerede videoer" value={num(c?.published ?? 0)} hint="bekræftet af TikTok" />
        <Stat label="Planlagte videoer" value={num(c?.scheduled ?? 0)} />
        <Stat label="Samlede klik" value={num(c?.clicks ?? 0)} />
        <Stat label="Samlede salg" value={num(c?.sales ?? 0)} hint="faktiske, importeret" />
        <Stat label="Samlet kommission" value={dkk(c?.commission ?? 0)} hint="faktisk" />
        <Stat
          label="Gratis fal.ai-saldo"
          value={freeLeft != null ? usd(freeLeft, 2) : "Ikke verificerbar"}
          hint={gensLeft != null ? `≈ ${gensLeft} gratis genereringer tilbage` : snap ? <Badge s={snap.free_access} /> : "Intet tjek endnu"}
        />
      </div>
      <div className="grid g2">
        <Card title="Systemstatus">
          <div className="kv">
            <div>Nødstop</div><div>{stop?.value === true ? <Badge s="BLOCKED" /> : <Badge s="OK" />}</div>
            <div>Database</div><div><Badge s={cfg.database ? "OK" : "NO"} /></div>
            <div>fal.ai-nøgle</div><div><Badge s={cfg.fal ? "OK" : "NO"} /></div>
            <div>Gratis adgang</div><div>{snap ? <><Badge s={snap.free_access} /> <span className="small muted">{formatCph(snap.created_at)}</span></> : <Badge s="UNKNOWN" />}</div>
            <div>Partner-Ads</div><div><Badge s={cfg.partnerAdsKey ? "OK" : "NO"} /></div>
            <div>TikTok-app</div><div><Badge s={cfg.tiktok ? "OK" : "NO"} /></div>
            <div>R2-lagring</div><div><Badge s={cfg.r2 ? "OK" : "UNKNOWN"} /></div>
            <div>Fejlede jobs (24 t)</div><div>{num(c?.failed24 ?? 0)}</div>
            <div>Venter på gratis generering</div><div>{num(c?.waiting ?? 0)}</div>
            <div>Seneste cron</div><div className="small">{lastCron ? `${formatCph(lastCron.created_at)} – ${lastCron.message}` : "–"}</div>
          </div>
        </Card>
        <Card title="Handlinger">
          <div className="row">
            <form action={runCronTask}><input type="hidden" name="task" value="daily" /><input type="hidden" name="back" value="/" /><button className="primary">Kør dagligt flow nu</button></form>
            <form action={runCronTask}><input type="hidden" name="task" value="publish" /><input type="hidden" name="back" value="/" /><button>Publicér forfaldne</button></form>
            <form action={runCronTask}><input type="hidden" name="task" value="analytics" /><input type="hidden" name="back" value="/" /><button>Opdatér analytics</button></form>
          </div>
          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "14px 0" }} />
          <form action={toggleEmergencyStop}>
            <input type="hidden" name="back" value="/" />
            <input type="hidden" name="on" value={stop?.value === true ? "false" : "true"} />
            <button className={stop?.value === true ? "" : "danger"}>{stop?.value === true ? "Deaktivér nødstop" : "AKTIVÉR NØDSTOP"}</button>
          </form>
          <h3 style={{ marginTop: 16 }}>Kommende slots</h3>
          <table>
            <tbody>
              {upcoming.map((u) => (
                <tr key={u.id}><td>{formatCph(u.slot_at)}</td><td><a href={`/studio?project=${u.id}`}>{u.name}</a></td><td><Badge s={u.status} /></td></tr>
              ))}
              {!upcoming.length ? <tr><td className="muted">Ingen planlagte slots endnu</td></tr> : null}
            </tbody>
          </table>
        </Card>
      </div>
    </Page>
  );
}
