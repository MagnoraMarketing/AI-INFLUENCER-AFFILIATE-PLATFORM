import { Page, Card, Badge } from "@/components/ui";
import { row, rows } from "@/lib/safe";
import { formatCph } from "@/lib/time";
import { approvePublish, rejectPublish, saveSchedule } from "../../actions";

export default async function Calendar({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const jobs = await rows<any>(
    `SELECT j.*, vp.caption, p.name, (SELECT url FROM video_assets a WHERE a.video_project_id=j.video_project_id AND a.kind IN ('final','video') ORDER BY (a.kind='final') DESC, a.id DESC LIMIT 1) AS video_url
     FROM publishing_jobs j JOIN video_projects vp ON vp.id=j.video_project_id LEFT JOIN products p ON p.id=vp.product_id
     ORDER BY j.scheduled_at DESC LIMIT 40`,
  );
  const slots = await rows<any>("SELECT slot_time FROM publishing_schedule WHERE is_active ORDER BY slot_time");
  const acc = await row<any>("SELECT creator_info FROM tiktok_accounts WHERE is_active ORDER BY updated_at DESC LIMIT 1");
  const audited = await row<any>("SELECT value FROM system_settings WHERE key='tiktok_app_audited'");
  const options: string[] = acc?.creator_info?.privacy_level_options ?? ["SELF_ONLY"];
  const upcomingProjects = await rows<any>(
    `SELECT vp.id, vp.slot_at, vp.status, vp.stage, p.name FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id
     WHERE vp.slot_at > now() - interval '1 day' ORDER BY vp.slot_at LIMIT 20`,
  );
  return (
    <Page title="Publishing Calendar" sub="Standard 09:00 og 17:00 (Europe/Copenhagen). Hvert opslag godkendes manuelt før publicering." msg={msg}>
      {audited?.value !== true ? (
        <div className="alert a-warn">TikTok-appen er ikke markeret som auditeret. Uauditerede apps kan kun publicere som <b>SELF_ONLY</b> (privat). Ansøg om audit i TikTok Developer Portal.</div>
      ) : null}
      <div className="grid g2">
        <Card title="Udgivelsestider">
          <form action={saveSchedule} className="row">
            <input name="slots" defaultValue={slots.map((s) => s.slot_time).join(", ") || "09:00, 17:00"} style={{ maxWidth: 220 }} />
            <button>Gem</button>
          </form>
          <p className="small muted">Vercel Cron kører kl. 08–09 og 16–17 dansk tid og publicerer godkendte opslag, hvis tidspunkt er nået.</p>
        </Card>
        <Card title="Planlagte projekter">
          <table><tbody>
            {upcomingProjects.map((p) => <tr key={p.id}><td>{formatCph(p.slot_at)}</td><td><a href={`/studio?project=${p.id}`}>{p.name}</a></td><td><Badge s={p.status} /></td><td className="small muted">{p.stage}</td></tr>)}
          </tbody></table>
          {!upcomingProjects.length ? <p className="muted small">Ingen.</p> : null}
        </Card>
      </div>
      {jobs.map((j) => (
        <Card key={j.id} title={`${formatCph(j.scheduled_at)} · ${j.name ?? ""}`} right={<Badge s={j.status} />}>
          <div className="grid" style={{ gridTemplateColumns: "200px 1fr" }}>
            <div>{j.video_url ? <video src={j.video_url} controls playsInline style={{ width: "100%" }} /> : null}</div>
            <div>
              {j.error ? <div className="alert a-warn">{j.error}</div> : null}
              {j.publish_id ? <p className="small">TikTok-status: <Badge s={j.tiktok_status} /> <span className="mono">{j.publish_id}</span></p> : null}
              {["WAITING_FOR_APPROVAL", "FAILED", "BLOCKED"].includes(j.status) ? (
                <form action={approvePublish}>
                  <input type="hidden" name="id" value={j.id} />
                  <label>Titel / caption</label>
                  <textarea name="title" rows={3} defaultValue={j.title ?? j.caption ?? ""} maxLength={2200} />
                  <div className="grid g2">
                    <div>
                      <label>Synlighed (fra TikTok creator_info)</label>
                      <select name="privacy_level" defaultValue={options.includes(j.privacy_level) ? j.privacy_level : options[0]}>
                        {options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </div>
                    <div>
                      <label>Tidspunkt (valgfrit)</label>
                      <input type="datetime-local" name="scheduled_at" />
                    </div>
                  </div>
                  <div className="row small" style={{ marginTop: 8 }}>
                    <label className="row"><input type="checkbox" name="disable_comment" defaultChecked={j.disable_comment} /> Slå kommentarer fra</label>
                    <label className="row"><input type="checkbox" name="disable_duet" defaultChecked={j.disable_duet} /> Slå duet fra</label>
                    <label className="row"><input type="checkbox" name="disable_stitch" defaultChecked={j.disable_stitch} /> Slå stitch fra</label>
                  </div>
                  <div className="row small">
                    <label className="row"><input type="checkbox" name="brand_content_toggle" defaultChecked={j.brand_content_toggle} /> Branded content (betalt partnerskab / affiliate)</label>
                    <label className="row"><input type="checkbox" name="brand_organic_toggle" defaultChecked={j.brand_organic_toggle} /> Egen virksomhed</label>
                  </div>
                  <p className="small">AI-genereret-markering (<span className="mono">is_aigc</span>) er altid slået til.</p>
                  <label className="row small"><input type="checkbox" name="consent" /> Jeg har set videoen og accepterer TikToks Music Usage Confirmation{j.brand_content_toggle ? " og Branded Content Policy" : ""}.</label>
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="primary">Godkend publicering</button>
                  </div>
                </form>
              ) : null}
              {["WAITING_FOR_APPROVAL", "PENDING"].includes(j.status) && !j.publish_id ? (
                <form action={rejectPublish} style={{ marginTop: 6 }}><input type="hidden" name="id" value={j.id} /><button>Afvis</button></form>
              ) : null}
            </div>
          </div>
        </Card>
      ))}
      {!jobs.length ? <Card><p className="muted">Ingen opslag endnu. Opslag oprettes når en video er færdig.</p></Card> : null}
    </Page>
  );
}
