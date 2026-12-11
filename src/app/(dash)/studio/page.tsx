import { Page, Card, Badge, usd } from "@/components/ui";
import { row, rows } from "@/lib/safe";
import { formatCph } from "@/lib/time";
import { appUrl } from "@/lib/env";
import { regenerateScript, requestGeneration } from "../../actions";

export default async function Studio({ searchParams }: { searchParams: Promise<{ project?: string; msg?: string }> }) {
  const { project, msg } = await searchParams;
  const projects = await rows<any>(
    `SELECT vp.id, vp.status, vp.stage, vp.slot_at, vp.created_at, p.name FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id
     ORDER BY vp.created_at DESC LIMIT 40`,
  );
  const id = Number(project ?? projects[0]?.id ?? 0);
  const vp = id ? await row<any>(
    `SELECT vp.*, p.name, p.merchant, p.price, p.image_url, l.code, l.target_url FROM video_projects vp
     LEFT JOIN products p ON p.id=vp.product_id LEFT JOIN affiliate_links l ON l.id=vp.affiliate_link_id WHERE vp.id=$1`, [id]) : null;
  const script = id ? await row<any>("SELECT * FROM video_scripts WHERE video_project_id=$1 ORDER BY version DESC LIMIT 1", [id]) : null;
  const assets = id ? await rows<any>("SELECT * FROM video_assets WHERE video_project_id=$1 ORDER BY id DESC", [id]) : [];
  const gens = id ? await rows<any>("SELECT * FROM video_generations WHERE video_project_id=$1 ORDER BY id DESC", [id]) : [];
  const jobs = id ? await rows<any>("SELECT id, type, status, error, attempts, created_at FROM jobs WHERE video_project_id=$1 ORDER BY id DESC LIMIT 10", [id]) : [];
  const video = assets.find((a) => a.kind === "final") ?? assets.find((a) => a.kind === "video");
  const audio = assets.find((a) => a.kind === "audio");
  return (
    <Page title="Video Studio" sub="Produkt · hook · manuskript · voiceover · undertekster · CTA · link · videoprompt" msg={msg}>
      <div className="grid" style={{ gridTemplateColumns: "260px 1fr" }}>
        <Card title="Projekter">
          {projects.map((p) => (
            <div key={p.id} style={{ padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
              <a href={`/studio?project=${p.id}`} style={{ fontWeight: p.id === id ? 700 : 400 }}>#{p.id} {p.name?.slice(0, 34)}</a>
              <div className="small"><Badge s={p.status} /> <span className="muted">{p.stage} · {formatCph(p.slot_at ?? p.created_at)}</span></div>
            </div>
          ))}
          {!projects.length ? <p className="muted small">Ingen projekter. Vælg “Lav video” under Products, eller kør det daglige flow.</p> : null}
        </Card>
        <div>
          {!vp ? <Card><p className="muted">Vælg et projekt.</p></Card> : (
            <>
              <Card title={`#${vp.id} · ${vp.name ?? ""}`} right={<Badge s={vp.status} />}>
                {vp.error ? <div className="alert a-warn">{vp.error}</div> : null}
                <div className="kv">
                  <div>Forhandler</div><div>{vp.merchant}</div>
                  <div>Slot</div><div>{formatCph(vp.slot_at)}</div>
                  <div>Stadie</div><div>{vp.stage}</div>
                  <div>Tracking-link</div><div className="mono small">{vp.code ? `${appUrl()}/go/${vp.code}` : "–"}</div>
                  <div>Affiliate-mål</div><div className="mono small" style={{ wordBreak: "break-all" }}>{vp.target_url || "–"}</div>
                  <div>Produktionsomkostning</div><div>{usd(vp.production_cost_usd)} (gratis credits)</div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <form action={regenerateScript}><input type="hidden" name="project_id" value={vp.id} /><button>Nyt manuskript</button></form>
                  <form action={requestGeneration}><input type="hidden" name="project_id" value={vp.id} /><button className="primary">Start gratis generering</button></form>
                </div>
                <p className="small muted">Generering starter kun hvis Free Usage Protection verificerer gratis adgang. Ellers gemmes projektet som WAITING_FOR_FREE_GENERATION.</p>
              </Card>
              {script ? (
                <Card title={`Manuskript v${script.version}`}>
                  <div className="kv">
                    <div>Hook ({script.hook_style})</div><div><b>{script.hook}</b></div>
                    <div>Manuskript</div><div>{script.body}</div>
                    <div>CTA</div><div>{script.cta}</div>
                    <div>Kameravinkel</div><div>{script.camera_angle}</div>
                    <div>Præsentation</div><div>{script.presentation_style}</div>
                    <div>Caption</div><div className="small">{vp.caption}</div>
                  </div>
                  <h3 style={{ marginTop: 12 }}>Voiceover-tekst</h3><pre>{script.full_text}</pre>
                  <h3>Videoprompt</h3><pre>{script.video_prompt}</pre>
                  <h3>Undertekster (SRT)</h3><pre>{script.subtitles_srt}</pre>
                </Card>
              ) : null}
              <Card title="Medier">
                {video ? <video src={video.url} controls playsInline style={{ maxHeight: 480 }} /> : <p className="muted">Ingen video endnu.</p>}
                {audio ? <div style={{ marginTop: 8 }}><audio src={audio.url} controls /></div> : <p className="small muted">Ingen voiceover (gratis TTS ikke tilgængelig eller ikke kørt).</p>}
              </Card>
              <Card title="Genereringer og jobs">
                <table>
                  <thead><tr><th>ID</th><th>Endpoint</th><th>Status</th><th className="num">Est. pris</th><th>Fejl</th></tr></thead>
                  <tbody>{gens.map((g) => <tr key={g.id}><td>{g.id}</td><td className="mono">{g.endpoint_id}</td><td><Badge s={g.status} /></td><td className="num">{usd(g.estimated_cost_usd)}</td><td className="small">{g.error}</td></tr>)}</tbody>
                </table>
                <table style={{ marginTop: 10 }}>
                  <thead><tr><th>Job</th><th>Type</th><th>Status</th><th>Forsøg</th><th>Fejl</th></tr></thead>
                  <tbody>{jobs.map((j) => <tr key={j.id}><td>{j.id}</td><td>{j.type}</td><td><Badge s={j.status} /></td><td>{j.attempts}</td><td className="small">{j.error}</td></tr>)}</tbody>
                </table>
              </Card>
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
