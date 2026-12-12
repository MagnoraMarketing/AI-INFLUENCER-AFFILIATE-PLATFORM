import { Page, Stat, Card, Badge, num, dkk } from "@/components/ui";
import { checkHf, type HfStatus } from "@/lib/hf/service";
import { row, rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { toggleEmergencyStop, runCronTask } from "../actions";
import { getActiveProfile } from "@/lib/pipeline/influencer";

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
  let hf: HfStatus | null = null;
  try { hf = await checkHf(); } catch {}
  const stop = await row<any>("SELECT value FROM system_settings WHERE key='emergency_stop'");
  const lastCron = await row<any>("SELECT created_at, message FROM system_logs WHERE source='cron' ORDER BY created_at DESC LIMIT 1");
  const cfg = configStatus();
  const upcoming = await rows<any>(
    `SELECT vp.id, vp.slot_at, vp.status, vp.stage, p.name FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id
     WHERE vp.slot_at > now() - interval '1 hour' ORDER BY vp.slot_at LIMIT 6`,
  );
  try { await getActiveProfile(); } catch {}
  const setup = await row<any>(`SELECT
    (SELECT count(*) FROM influencer_assets a JOIN influencer_profiles p ON p.id=a.profile_id AND p.is_active WHERE a.kind='reference_image') AS refs,
    (SELECT count(*) FROM affiliate_programs WHERE is_approved AND is_active AND deeplink_template IS NOT NULL) AS campaigns,
    (SELECT count(*) FROM tiktok_accounts WHERE is_active) AS tiktok`);
  const latest = await rows<any>(
    `SELECT DISTINCT ON (vp.id) vp.id, vp.status, p.name, a.url AS thumb FROM video_projects vp
     LEFT JOIN products p ON p.id=vp.product_id
     LEFT JOIN video_assets a ON a.video_project_id=vp.id AND a.kind='thumbnail'
     ORDER BY vp.id DESC, a.id DESC LIMIT 4`,
  );
  const steps: { ok: boolean; title: string; text: string; href: string; action: string }[] = [
    { ok: !!hf?.connected, title: "Forbind Hugging Face", text: "Gratis video, stemme og billeder (0 kr.)", href: "/ai", action: "Indsæt token" },
    { ok: Number(setup?.refs ?? 0) > 0, title: "Kelly er klar", text: "Fast ansigt i alle videoer", href: "/influencer", action: "Se Kelly" },
    { ok: Number(setup?.campaigns ?? 0) > 0, title: "Kampagne med affiliate-link", text: `${num(setup?.campaigns ?? 0)} kampagne(r) klar til sporbare links`, href: "/partner-ads", action: "Indsæt link" },
    { ok: Number(setup?.tiktok ?? 0) > 0, title: "Forbind TikTok (valgfrit)", text: "Ellers downloader du videoen og deler selv", href: "/tiktok", action: "Forbind" },
  ];
  const ready = steps.slice(0, 3).every((x) => x.ok);
  return (
    <Page title="Overblik" sub="Kelly laver salgsvideoer til dine Partner-Ads-kampagner" msg={msg}>
      <section className="hero card">
        <div>
          <h2 style={{ margin: 0 }}>{ready ? "Klar til næste salgsvideo" : "Kom i gang – 3 trin"}</h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Vælg en kampagne og indsæt et produktlink. Kelly laver manuskript, stemme og en 9:16-video med produkt, pris og sporbart link.
          </p>
        </div>
        <a className="btn primary big" href="/studio">+ Lav salgsvideo</a>
      </section>

      <div className="grid g4">
        {steps.map((st, i) => (
          <a key={st.title} href={st.href} className={`card setup${st.ok ? " done" : ""}`}>
            <div className="stepnum">{st.ok ? "✓" : i + 1}</div>
            <div>
              <b>{st.title}</b>
              <div className="small muted">{st.text}</div>
              {!st.ok ? <div className="small" style={{ marginTop: 4, color: "var(--accent)" }}>{st.action} →</div> : null}
            </div>
          </a>
        ))}
      </div>

      <div className="grid g4">
        <Stat label="Videoer lavet" value={num(c?.produced ?? 0)} hint={`${num(c?.published ?? 0)} udgivet på TikTok`} />
        <Stat label="Klik på links" value={num(c?.clicks ?? 0)} />
        <Stat label="Salg" value={num(c?.sales ?? 0)} hint="fra Partner-Ads" />
        <Stat label="Indtjening" value={dkk(c?.commission ?? 0)} hint="faktisk kommission" />
      </div>

      <div className="grid g2">
        <Card title="Seneste videoer" right={<a className="small" href="/library">Se alle →</a>}>
          {latest.length ? (
            <div className="vgrid">
              {latest.map((v) => (
                <a key={v.id} href={`/studio?project=${v.id}`} className="vcard">
                  {v.thumb ? <img src={v.thumb} alt="" /> : <div className="ph">Ingen video endnu</div>}
                  <div className="small" style={{ fontWeight: 600 }}>{v.name?.slice(0, 40) ?? `#${v.id}`}</div>
                  <Badge s={v.status} />
                </a>
              ))}
            </div>
          ) : <p className="muted">Ingen videoer endnu. Tryk “Lav salgsvideo”.</p>}
        </Card>
        <Card title="Næste automatiske videoer">
          <table>
            <tbody>
              {upcoming.map((u) => (
                <tr key={u.id}><td className="small muted">{formatCph(u.slot_at)}</td><td><a href={`/studio?project=${u.id}`}>{u.name}</a></td><td><Badge s={u.status} /></td></tr>
              ))}
              {!upcoming.length ? <tr><td className="muted">Planlægges automatisk hver morgen kl. 06</td></tr> : null}
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: 8 }}>
            Gratis AI i dag: {hf ? `${Math.max(0, hf.maxRuns - hf.runsLast24h)} af ${hf.maxRuns} kald tilbage` : "ukendt"}
            {Number(c?.waiting ?? 0) > 0 ? ` · ${num(c?.waiting)} venter på næste gratis kvote` : ""}
          </p>
        </Card>
      </div>

      <details className="card">
        <summary><b>Avanceret: systemstatus og handlinger</b> {Number(c?.failed24 ?? 0) > 0 ? <Badge s="FAILED" /> : null}</summary>
        <div className="grid g2" style={{ marginTop: 12 }}>
          <div className="kv">
            <div>Nødstop</div><div>{stop?.value === true ? <Badge s="BLOCKED" /> : <Badge s="OK" />}</div>
            <div>Database</div><div><Badge s={cfg.database ? "OK" : "NO"} /></div>
            <div>Hugging Face</div><div>{hf?.connected ? <Badge s="OK" /> : <a href="/ai"><Badge s="NO" /></a>}</div>
            <div>Gratis generering</div><div><Badge s={hf?.allowed ? "OK" : "BLOCKED"} /> <span className="small muted">{hf?.label ?? ""}</span></div>
            <div>Partner-Ads API</div><div><Badge s={cfg.partnerAdsKey ? "OK" : "NO"} /></div>
            <div>TikTok-app</div><div><Badge s={cfg.tiktok ? "OK" : "NO"} /></div>
            <div>Fejlede jobs (24 t)</div><div>{num(c?.failed24 ?? 0)}</div>
            <div>Importerede produkter</div><div>{num(c?.products ?? 0)}</div>
            <div>Seneste cron</div><div className="small">{lastCron ? `${formatCph(lastCron.created_at)} – ${lastCron.message}` : "–"}</div>
          </div>
          <div>
            <div className="row">
              <form action={runCronTask}><input type="hidden" name="task" value="daily" /><input type="hidden" name="back" value="/" /><button>Kør dagligt flow nu</button></form>
              <form action={runCronTask}><input type="hidden" name="task" value="publish" /><input type="hidden" name="back" value="/" /><button>Publicér forfaldne</button></form>
              <form action={runCronTask}><input type="hidden" name="task" value="analytics" /><input type="hidden" name="back" value="/" /><button>Opdatér statistik</button></form>
            </div>
            <form action={toggleEmergencyStop} style={{ marginTop: 14 }}>
              <input type="hidden" name="back" value="/" />
              <input type="hidden" name="on" value={stop?.value === true ? "false" : "true"} />
              <button className={stop?.value === true ? "" : "danger"}>{stop?.value === true ? "Deaktivér nødstop" : "AKTIVÉR NØDSTOP"}</button>
            </form>
          </div>
        </div>
      </details>
    </Page>
  );
}
