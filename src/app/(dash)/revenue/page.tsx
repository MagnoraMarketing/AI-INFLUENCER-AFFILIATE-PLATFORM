import { Page, Card, dkk, num } from "@/components/ui";
import { rows, row } from "@/lib/safe";
import { uploadSalesCsv } from "../../actions";
import { classifyCategory } from "@/lib/content/categories";

const PER_VIDEO = `
  SELECT vp.id, vp.hook, vs.hook_style, p.name, p.category, p.description, p.merchant,
    (SELECT count(*) FROM affiliate_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id WHERE l.video_project_id=vp.id AND NOT c.is_bot) AS clicks,
    (SELECT count(*) FROM affiliate_conversions v JOIN affiliate_links l ON l.id=v.affiliate_link_id WHERE l.video_project_id=vp.id) AS sales,
    (SELECT COALESCE(sum(cm.amount),0) FROM affiliate_commissions cm JOIN affiliate_conversions v ON v.id=cm.conversion_id JOIN affiliate_links l ON l.id=v.affiliate_link_id WHERE l.video_project_id=vp.id AND cm.is_actual) AS commission,
    vp.production_cost_usd, t.view_count
  FROM video_projects vp LEFT JOIN products p ON p.id=vp.product_id
  LEFT JOIN LATERAL (SELECT hook_style FROM video_scripts WHERE video_project_id=vp.id ORDER BY version DESC LIMIT 1) vs ON true
  LEFT JOIN tiktok_posts t ON t.video_project_id=vp.id`;

export default async function Revenue({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const videos = await rows<any>(`${PER_VIDEO} ORDER BY commission DESC, clicks DESC LIMIT 200`);
  const tot = await row<any>(`SELECT (SELECT count(*) FROM affiliate_conversions) AS sales, (SELECT COALESCE(sum(amount),0) FROM affiliate_commissions WHERE is_actual) AS comm,
     (SELECT count(*) FROM affiliate_conversions WHERE affiliate_link_id IS NULL) AS unattributed`);
  const byProduct = await rows<any>(
    `SELECT p.name, p.merchant, count(DISTINCT v.id) AS sales, COALESCE(sum(cm.amount),0) AS commission
     FROM affiliate_conversions v JOIN products p ON p.id=v.product_id LEFT JOIN affiliate_commissions cm ON cm.conversion_id=v.id
     GROUP BY p.id ORDER BY commission DESC LIMIT 10`,
  );
  const agg = (key: (v: any) => string) => {
    const m = new Map<string, { clicks: number; sales: number; commission: number; videos: number }>();
    for (const v of videos) {
      const k = key(v) || "–";
      const a = m.get(k) ?? { clicks: 0, sales: 0, commission: 0, videos: 0 };
      a.clicks += Number(v.clicks); a.sales += Number(v.sales); a.commission += Number(v.commission); a.videos++;
      m.set(k, a);
    }
    return [...m.entries()].sort((a, b) => b[1].commission - a[1].commission || b[1].clicks - a[1].clicks);
  };
  const byHook = agg((v) => v.hook_style);
  const byCat = agg((v) => classifyCategory(v.category, v.name, v.description));
  const AggTable = ({ data }: { data: [string, any][] }) => (
    <table><thead><tr><th></th><th className="num">Videoer</th><th className="num">Klik</th><th className="num">Salg</th><th className="num">Kommission</th></tr></thead>
      <tbody>{data.map(([k, a]) => <tr key={k}><td>{k}</td><td className="num">{a.videos}</td><td className="num">{num(a.clicks)}</td><td className="num">{num(a.sales)}</td><td className="num">{dkk(a.commission)}</td></tr>)}</tbody></table>
  );
  return (
    <Page title="Affiliate Revenue" sub="Kun faktiske salg og kommissioner fra Partner-Ads. Intet estimeres her." msg={msg}>
      <div className="grid g3">
        <div className="card stat"><div className="label">Salg</div><div className="value">{num(tot?.sales ?? 0)}</div></div>
        <div className="card stat"><div className="label">Kommission (faktisk)</div><div className="value">{dkk(tot?.comm ?? 0)}</div></div>
        <div className="card stat"><div className="label">Salg uden video-attribution</div><div className="value">{num(tot?.unattributed ?? 0)}</div><div className="hint">mangler uid/sub-ID</div></div>
      </div>
      <Card title="Importér salg (CSV fra Partner-Ads)">
        <form action={uploadSalesCsv} className="row">
          <input type="file" name="file" accept=".csv,text/csv" style={{ maxWidth: 320 }} />
          <button className="primary">Importér</button>
        </form>
        <p className="small muted">Eksportér salgsspecifikation fra Partner-Ads som CSV. Kolonner genkendes automatisk (ordrenr, provision, uid, dato, status, omsætning). Rækker uden ordre-ID eller provision afvises. Dubletter ignoreres.</p>
      </Card>
      <div className="grid g2">
        <Card title="Bedste hooks"><AggTable data={byHook} /></Card>
        <Card title="Bedste kategorier"><AggTable data={byCat} /></Card>
      </div>
      <Card title="Bedste produkter">
        <table><thead><tr><th>Produkt</th><th>Forhandler</th><th className="num">Salg</th><th className="num">Kommission</th></tr></thead>
          <tbody>{byProduct.map((p, i) => <tr key={i}><td>{p.name}</td><td>{p.merchant}</td><td className="num">{num(p.sales)}</td><td className="num">{dkk(p.commission)}</td></tr>)}</tbody></table>
        {!byProduct.length ? <p className="muted small">Ingen salg endnu.</p> : null}
      </Card>
      <Card title="Pr. video (mest indbringende først)">
        <table><thead><tr><th>Video</th><th>Hook</th><th className="num">Visninger</th><th className="num">Klik</th><th className="num">Salg</th><th className="num">Kommission</th><th className="num">Klik→salg</th></tr></thead>
          <tbody>{videos.map((v) => (
            <tr key={v.id}><td><a href={`/studio?project=${v.id}`}>#{v.id} {v.name?.slice(0, 40)}</a></td><td className="small">{v.hook_style}</td><td className="num">{num(v.view_count)}</td>
              <td className="num">{num(v.clicks)}</td><td className="num">{num(v.sales)}</td><td className="num">{dkk(v.commission)}</td>
              <td className="num">{Number(v.clicks) > 0 ? `${((Number(v.sales) / Number(v.clicks)) * 100).toFixed(1)} %` : "–"}</td></tr>
          ))}</tbody></table>
      </Card>
    </Page>
  );
}
