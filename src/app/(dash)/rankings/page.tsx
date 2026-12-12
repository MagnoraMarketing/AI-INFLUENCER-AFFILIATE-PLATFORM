import { Page, Card, Badge, dkk } from "@/components/ui";
import { rows } from "@/lib/safe";
import { runCronTask } from "../../actions";
import { formatCph } from "@/lib/time";

export default async function Rankings({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const list = await rows<any>(
    `SELECT p.id, p.name, p.merchant, p.price, p.score, p.expected_earnings, p.score_breakdown, p.ranked_at FROM products p
     JOIN affiliate_programs a ON a.id=p.program_id AND a.is_approved
     WHERE NOT p.is_excluded AND COALESCE(p.score,0) > 0 ORDER BY p.score DESC LIMIT 50`,
  );
  return (
    <Page title="Bedste produkter" sub="Rangeret efter forventet nettoindtjening pr. video. Grøn = faktiske data, gul = estimat." msg={msg}>
      <Card right={<form action={runCronTask}><input type="hidden" name="task" value="analytics" /><input type="hidden" name="back" value="/rankings" /><button>Genberegn</button></form>}>
        <table>
          <thead><tr><th>#</th><th>Produkt</th><th className="num">Pris</th><th className="num">Forv. netto/video</th><th>Grundlag</th><th>Rangeret</th></tr></thead>
          <tbody>
            {list.map((p, i) => (
              <tr key={p.id}>
                <td>{i + 1}</td>
                <td><div>{p.name}</div><div className="small muted">{p.merchant}</div></td>
                <td className="num">{p.price ? dkk(p.price) : "–"}</td>
                <td className="num">{dkk(p.expected_earnings)}</td>
                <td className="small">
                  {Object.entries(p.score_breakdown ?? {}).map(([k, v]: any) => (
                    <span key={k} style={{ marginRight: 6, display: "inline-block" }}>
                      <span className="muted">{k}</span> {String(v.value)} <Badge s={v.source} />
                    </span>
                  ))}
                </td>
                <td className="small">{formatCph(p.ranked_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length ? <p className="muted">Ingen rangerede produkter endnu.</p> : null}
      </Card>
    </Page>
  );
}
