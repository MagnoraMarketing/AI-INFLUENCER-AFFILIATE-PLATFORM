import { Page, Card, Badge, usd } from "@/components/ui";
import { rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { addEndpoint, refreshFalPrices, saveSettings, toggleEndpoint, updateEndpointUnits } from "../../actions";

export default async function Fal({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const cfg = configStatus();
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  const eps = await rows<any>("SELECT * FROM fal_endpoints ORDER BY purpose, endpoint_id");
  const adminKey = !!process.env.FAL_ADMIN_KEY;
  return (
    <Page title="fal.ai Settings" sub="Nøgler bruges kun server-side. Priser hentes live fra fal Platform API." msg={msg}>
      <div className="grid g2">
        <Card title="Forbindelse">
          <div className="kv">
            <div>FAL_KEY</div><div><Badge s={cfg.fal ? "OK" : "NO"} /></div>
            <div>FAL_ADMIN_KEY (kun saldo-læsning)</div><div>{adminKey ? <Badge s="OK" /> : <Badge s="UNKNOWN" />}</div>
          </div>
          {!adminKey ? (
            <p className="small alert a-warn">Saldo-endpointet (<span className="mono">/v1/account/billing</span>) kræver en ADMIN-scoped nøgle. Din nuværende nøgle kan hente priser, men ikke saldo – derfor er gratis adgang UKENDT og generering blokeret. Opret en ekstra nøgle med scope ADMIN på fal.ai → Keys og gem den som <span className="mono">FAL_ADMIN_KEY</span> i Vercel. Systemet bruger den udelukkende til GET-forespørgsler.</p>
          ) : null}
          <form action={refreshFalPrices}><input type="hidden" name="back" value="/fal" /><button>Hent aktuelle priser</button></form>
        </Card>
        <Card title="Modelvalg">
          <form action={saveSettings}>
            <input type="hidden" name="_keys" value="fal_video_endpoint,fal_compose_endpoint,fal_max_generations_per_day" />
            <input type="hidden" name="back" value="/fal" />
            <label>Video-endpoint</label>
            <select name="fal_video_endpoint" defaultValue={s.fal_video_endpoint}>
              {eps.filter((e) => /video/.test(e.purpose)).map((e) => <option key={e.endpoint_id} value={e.endpoint_id}>{e.label ?? e.endpoint_id}</option>)}
            </select>
            <label>Voiceover-merge-endpoint</label>
            <select name="fal_compose_endpoint" defaultValue={s.fal_compose_endpoint}>
              <option value="">(ingen)</option>
              {eps.filter((e) => e.purpose === "compose").map((e) => <option key={e.endpoint_id} value={e.endpoint_id}>{e.label ?? e.endpoint_id}</option>)}
            </select>
            <label>Maks genereringer pr. døgn</label>
            <input type="number" name="fal_max_generations_per_day" min={0} max={10} defaultValue={s.fal_max_generations_per_day} />
            <div style={{ marginTop: 10 }}><button className="primary">Gem</button></div>
          </form>
        </Card>
      </div>
      <Card title="Godkendte endpoints (allowlist)">
        <table>
          <thead><tr><th>Endpoint</th><th>Formål</th><th className="num">Enhedspris</th><th>Enhed</th><th>Forv. enheder</th><th className="num">Est. pr. kørsel</th><th>Pris</th><th>Tjekket</th><th>Aktiv</th></tr></thead>
          <tbody>
            {eps.map((e) => (
              <tr key={e.endpoint_id}>
                <td><div className="mono">{e.endpoint_id}</div><div className="small muted">{e.notes}</div></td>
                <td className="small">{e.purpose}</td>
                <td className="num">{e.unit_price != null ? usd(e.unit_price, 4) : "–"}</td>
                <td className="small">{e.unit ?? "–"}</td>
                <td>
                  <form action={updateEndpointUnits} className="row"><input type="hidden" name="endpoint_id" value={e.endpoint_id} />
                    <input name="expected_units" type="number" step="0.1" min="0.1" defaultValue={e.expected_units} style={{ width: 70 }} /><button>OK</button></form>
                </td>
                <td className="num">{e.unit_price != null ? usd(Number(e.unit_price) * Number(e.expected_units)) : "–"}</td>
                <td><Badge s={e.price_status} /></td>
                <td className="small">{formatCph(e.price_checked_at)}</td>
                <td>
                  <form action={toggleEndpoint}><input type="hidden" name="endpoint_id" value={e.endpoint_id} /><input type="hidden" name="enable" value={e.is_enabled ? "false" : "true"} />
                    <button>{e.is_enabled ? "Deaktivér" : "Aktivér"}</button></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={addEndpoint} className="row" style={{ marginTop: 12 }}>
          <input name="endpoint_id" placeholder="fal-ai/…" style={{ maxWidth: 320 }} />
          <select name="purpose" style={{ maxWidth: 170 }}>
            {["image-to-video", "text-to-video", "lipsync", "avatar", "text-to-image", "compose", "audio"].map((p) => <option key={p}>{p}</option>)}
          </select>
          <input name="label" placeholder="Navn" style={{ maxWidth: 200 }} />
          <input name="expected_units" type="number" step="0.1" placeholder="enheder" style={{ maxWidth: 100 }} />
          <button>Tilføj endpoint</button>
        </form>
        <p className="small muted">Endpoints uden kendt pris eller med ukendt prisenhed afvises altid. Nye endpoints tilføjes deaktiveret.</p>
      </Card>
    </Page>
  );
}
