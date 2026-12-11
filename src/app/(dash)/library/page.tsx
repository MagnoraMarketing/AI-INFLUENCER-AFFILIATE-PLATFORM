import { Page, Card, Badge } from "@/components/ui";
import { rows } from "@/lib/safe";
import { formatCph } from "@/lib/time";

export default async function Library() {
  const vids = await rows<any>(
    `SELECT DISTINCT ON (vp.id) vp.id, vp.title, vp.status, vp.stage, vp.created_at, a.url, a.kind, a.source, p.name, t.share_url, t.view_count
     FROM video_projects vp JOIN video_assets a ON a.video_project_id=vp.id AND a.kind IN ('final','video')
     LEFT JOIN products p ON p.id=vp.product_id LEFT JOIN tiktok_posts t ON t.video_project_id=vp.id
     ORDER BY vp.id DESC, (a.kind='final') DESC, a.id DESC LIMIT 60`,
  );
  return (
    <Page title="Video Library" sub="Alle producerede videoer">
      <div className="grid g4">
        {vids.map((v) => (
          <div key={v.id} className="card">
            <video src={v.url} controls playsInline preload="metadata" style={{ width: "100%", aspectRatio: "9/16", objectFit: "cover" }} />
            <div style={{ marginTop: 6 }}><a href={`/studio?project=${v.id}`}>#{v.id} {v.name?.slice(0, 40)}</a></div>
            <div className="small"><Badge s={v.status} /> <span className="muted">{formatCph(v.created_at)}</span></div>
            <div className="small muted">{v.source}</div>
            {v.share_url ? <a className="small" href={v.share_url} target="_blank" rel="noreferrer">Se på TikTok</a> : null}
          </div>
        ))}
      </div>
      {!vids.length ? <Card><p className="muted">Ingen videoer endnu. Videoer genereres kun med verificeret gratis fal.ai-adgang.</p></Card> : null}
    </Page>
  );
}
