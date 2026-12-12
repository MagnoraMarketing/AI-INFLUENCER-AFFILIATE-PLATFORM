import { Page, Card, Badge, dkk, num } from "@/components/ui";
import { rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { importProgramFeed, saveProgram, saveSettings, runCronTask } from "../../actions";

export default async function PartnerAds({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const cfg = configStatus();
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  const programs = await rows<any>(
    `SELECT a.*, (SELECT count(*) FROM products p WHERE p.program_id=a.id) AS products FROM affiliate_programs a WHERE network='partner-ads' ORDER BY is_approved DESC, category, merchant`,
  );
  return (
    <Page title="Kampagner (Partner-Ads)" sub="Kun godkendte programmer bruges. Provisioner er dine egne satser og låst mod overskrivning." msg={msg}>
      <div className="grid g2">
        <Card title="Forbindelse">
          <div className="kv">
            <div>PARTNERADS_KEY</div><div><Badge s={cfg.partnerAdsKey ? "OK" : "NO"} /></div>
            <div>Klik-API</div><div className="small">klikoversigt_xml.php (verificeret, med uid)</div>
            <div>Programmer</div><div className="small">programoversigt_xml.php / programmer_xml.php</div>
            <div>Saldo</div><div className="small">saldo_xml.php</div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <form action={runCronTask}><input type="hidden" name="task" value="daily" /><input type="hidden" name="back" value="/partner-ads" /><button>Kør import + rangering</button></form>
          </div>
        </Card>
        <Card title="Indstillinger">
          <form action={saveSettings}>
            <input type="hidden" name="_keys" value="partnerads_partner_id,partnerads_subid_param,partnerads_report_url,default_commission_percent" />
            <input type="hidden" name="back" value="/partner-ads" />
            <label>Partner-ID (tal – eller indsæt bare et affiliate-link fra Partner-Ads)</label>
            <input name="partnerads_partner_id" defaultValue={s.partnerads_partner_id} placeholder="fx 52168 eller https://www.partner-ads.com/dk/klikbanner.php?partnerid=…" />
            <label>Sub-ID-parameter</label>
            <input name="partnerads_subid_param" defaultValue={s.partnerads_subid_param} />
            <label>Salgsrapport-URL (XML, valgfri – {"{key}"} erstattes med nøglen)</label>
            <input name="partnerads_report_url" defaultValue={s.partnerads_report_url} placeholder="https://www.partner-ads.com/dk/…?key={key}" />
            <label>Standardprovision % (kun hvis ukendt)</label>
            <input name="default_commission_percent" type="number" step="0.1" defaultValue={s.default_commission_percent} />
            <div style={{ marginTop: 10 }}><button className="primary">Gem</button></div>
          </form>
        </Card>
      </div>
      <Card title="Programmer">
        <table>
          <thead><tr><th>Program</th><th>Kategori</th><th>Provision</th><th>Feed</th><th className="num">Produkter</th><th>Seneste import</th><th>Feed-URL / deeplink</th><th></th></tr></thead>
          <tbody>
            {programs.map((p) => (
              <tr key={p.id} style={{ opacity: p.is_approved ? 1 : 0.5 }}>
                <td><div><b>{p.merchant}</b></div><div className="small">{p.is_approved ? <Badge s="COMPLETED" /> : <Badge s="BLOCKED" />} <span className="muted">ID {p.external_program_id}</span></div></td>
                <td className="small">{p.category}</td>
                <td className="small">{p.commission_type === "fixed" ? `${dkk(p.lead_value)} / lead` : `${num(p.commission_value)} %`}{p.commission_locked ? " 🔒" : ""}</td>
                <td>{p.has_feed ? "Ja" : "Lead"}</td>
                <td className="num">{num(p.products)}</td>
                <td className="small">{formatCph(p.last_import_at)}<div className="muted">{p.last_import_status}</div></td>
                <td style={{ minWidth: 280 }}>
                  <form action={saveProgram}>
                    <input type="hidden" name="id" value={p.id} />
                    <input name="feed_url" defaultValue={p.feed_url ?? ""} placeholder="Feed-URL (https) fra Partner-Ads" />
                    <input name="deeplink_template" defaultValue={p.deeplink_template ?? ""} placeholder="Indsæt affiliate-link fra Partner-Ads" style={{ marginTop: 4 }} />
                    <label className="row small"><input type="checkbox" name="is_active" defaultChecked={p.is_active} /> Aktiv</label>
                    <button>Gem</button>
                  </form>
                </td>
                <td>{p.has_feed && p.is_approved ? <form action={importProgramFeed}><input type="hidden" name="id" value={p.id} /><button>Importér nu</button></form> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">Feed-URL: Partner-Ads → Værktøjer → Produktfeeds → vælg program → kopiér XML-linket. Affiliate-link: indsæt linket fra programmets side under "Reklameudvalg / Affiliatelinks" (begge formater virker) – det omdannes automatisk til et produkt-deeplink, og dit Partner-ID gemmes første gang. Sub-ID (uid=v&lt;projekt&gt;) tilføjes automatisk, så klik og salg kan spores pr. video.</p>
      </Card>
    </Page>
  );
}
