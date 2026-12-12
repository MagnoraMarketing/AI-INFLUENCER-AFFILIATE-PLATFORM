import { Page, Card, Badge, dkk, num } from "@/components/ui";
import { rows } from "@/lib/safe";
import { createProject, saveProductLink, toggleExclude } from "../../actions";
import { productAffiliateLink } from "@/lib/partnerads/links";

export default async function Products({ searchParams }: { searchParams: Promise<{ q?: string; program?: string; msg?: string }> }) {
  const { q = "", program = "", msg } = await searchParams;
  const list = await rows<any>(
    `SELECT p.*, a.merchant AS program, a.deeplink_template, a.commission_type, a.commission_value, a.lead_value FROM products p
     JOIN affiliate_programs a ON a.id=p.program_id AND a.is_approved
     WHERE ($1='' OR p.name ILIKE '%'||$1||'%' OR p.brand ILIKE '%'||$1||'%') AND ($2='' OR a.id::text=$2)
     ORDER BY p.score DESC NULLS LAST, p.id LIMIT 200`,
    [q, program],
  );
  const programs = await rows<any>("SELECT id, merchant FROM affiliate_programs WHERE is_approved ORDER BY merchant");
  return (
    <Page title="Produkter" sub="Produkter fra dine godkendte Partner-Ads-programmer" msg={msg}>
      <Card>
        <form className="row">
          <input name="q" defaultValue={q} placeholder="Søg navn/brand" style={{ maxWidth: 280 }} />
          <select name="program" defaultValue={program} style={{ maxWidth: 260 }}>
            <option value="">Alle programmer</option>
            {programs.map((p) => <option key={p.id} value={p.id}>{p.merchant}</option>)}
          </select>
          <button>Filtrér</button>
        </form>
      </Card>
      <Card title={`${list.length} produkter`}>
        <table>
          <thead><tr><th></th><th>Produkt</th><th>Forhandler</th><th>Kategori</th><th className="num">Pris</th><th>Lager</th><th>Provision</th><th className="num">Score</th><th>Affiliate-link</th><th></th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} style={{ opacity: p.is_excluded ? 0.5 : 1 }}>
                <td>{p.image_url ? <img src={p.image_url} alt="" className="thumb" /> : null}</td>
                <td><div>{p.name}</div><div className="small muted">{p.brand ?? ""} · ID {p.external_id}{p.is_service ? " · lead/service" : ""}</div></td>
                <td>{p.program}</td>
                <td className="small">{p.category}</td>
                <td className="num">{p.price ? dkk(p.price) : "–"}</td>
                <td>{p.in_stock === null ? <Badge s="UNKNOWN" /> : p.in_stock ? <Badge s="YES" /> : <Badge s="NO" />}</td>
                <td className="small">{p.commission_type === "fixed" ? `${dkk(p.lead_value)} pr. lead` : `${num(p.commission_value)} %`}</td>
                <td className="num">{p.score != null ? Number(p.score).toFixed(2) : "–"}</td>
                <td style={{ minWidth: 300 }}>
                  {(() => {
                    const link = productAffiliateLink(p, p.deeplink_template);
                    return (
                      <form action={saveProductLink} className="linkedit">
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="back" value={`/products${q || program ? `?q=${encodeURIComponent(q)}&program=${program}` : ""}`} />
                        <input name="link" defaultValue={link ?? ""} placeholder="Indsæt affiliate-link fra Partner-Ads" className="mono" />
                        <div className="row small">
                          <button>Gem</button>
                          {p.manual_affiliate_url ? <button name="reset" value="1">Brug automatisk</button> : null}
                          <span className="muted">{p.manual_affiliate_url ? "Eget link" : link ? "Automatisk" : "Mangler link"}</span>
                        </div>
                      </form>
                    );
                  })()}
                </td>
                <td>
                  <div className="row">
                    <form action={createProject}><input type="hidden" name="product_id" value={p.id} /><button>Lav video</button></form>
                    <form action={toggleExclude}><input type="hidden" name="id" value={p.id} /><button>{p.is_excluded ? "Medtag" : "Udelad"}</button></form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length ? <p className="muted">Ingen produkter endnu. Gå til <a href="/partner-ads">Kampagner (Partner-Ads)</a> og importér feeds.</p> : null}
      </Card>
    </Page>
  );
}
