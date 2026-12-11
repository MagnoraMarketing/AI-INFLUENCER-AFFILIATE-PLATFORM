import { Page, Card, num } from "@/components/ui";
import { rows, row } from "@/lib/safe";
import { formatCph } from "@/lib/time";

export default async function Analytics() {
  const posts = await rows<any>(
    `SELECT t.*, vp.hook, p.name, (SELECT count(*) FROM affiliate_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id WHERE l.video_project_id=vp.id AND NOT c.is_bot) AS clicks
     FROM tiktok_posts t LEFT JOIN video_projects vp ON vp.id=t.video_project_id LEFT JOIN products p ON p.id=vp.product_id
     ORDER BY t.confirmed_at DESC NULLS LAST LIMIT 100`,
  );
  const tot = await row<any>(`SELECT COALESCE(sum(view_count),0) v, COALESCE(sum(like_count),0) l, COALESCE(sum(comment_count),0) c, COALESCE(sum(share_count),0) s FROM tiktok_posts`);
  return (
    <Page title="TikTok Analytics" sub="Data fra TikTok Display API (video.list). Profilbesøg udstilles ikke af API'et.">
      <div className="grid g4">
        <div className="card stat"><div className="label">Visninger</div><div className="value">{num(tot?.v ?? 0)}</div></div>
        <div className="card stat"><div className="label">Likes</div><div className="value">{num(tot?.l ?? 0)}</div></div>
        <div className="card stat"><div className="label">Kommentarer</div><div className="value">{num(tot?.c ?? 0)}</div></div>
        <div className="card stat"><div className="label">Delinger</div><div className="value">{num(tot?.s ?? 0)}</div></div>
      </div>
      <Card title="Videoer">
        <table>
          <thead><tr><th>Publiceret</th><th>Video</th><th>Hook</th><th className="num">Visninger</th><th className="num">Likes</th><th className="num">Komm.</th><th className="num">Delinger</th><th className="num">Klik</th><th>Opdateret</th></tr></thead>
          <tbody>
            {posts.map((p) => (
              <tr key={p.id}>
                <td className="small">{formatCph(p.confirmed_at)}</td>
                <td>{p.share_url ? <a href={p.share_url} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</td>
                <td className="small">{p.hook}</td>
                <td className="num">{num(p.view_count)}</td><td className="num">{num(p.like_count)}</td><td className="num">{num(p.comment_count)}</td><td className="num">{num(p.share_count)}</td>
                <td className="num">{num(p.clicks)}</td>
                <td className="small">{formatCph(p.metrics_updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!posts.length ? <p className="muted">Ingen publicerede videoer endnu.</p> : null}
      </Card>
    </Page>
  );
}
