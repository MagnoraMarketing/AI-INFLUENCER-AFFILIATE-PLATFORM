import { Page, Card, Badge, usd } from "@/components/ui";
import { row, rows } from "@/lib/safe";
import { configStatus } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { clearAttestation, runFreeAccessCheck, saveAttestation, saveSettings, toggleEmergencyStop } from "../../actions";

export default async function Protection({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const cfg = configStatus();
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  const ep = await row<any>("SELECT * FROM fal_endpoints WHERE endpoint_id=$1", [s.fal_video_endpoint]);
  const snap = await row<any>("SELECT * FROM free_credit_snapshots ORDER BY created_at DESC LIMIT 1");
  const logs = await rows<any>("SELECT * FROM fal_usage_logs ORDER BY created_at DESC LIMIT 50");
  const att = s.fal_free_credit_attestation;
  const label = (snap?.raw as any)?.label ?? "Intet tjek endnu";
  return (
    <Page title="Free Usage Protection" sub="Ingen videogenerering uden verificeret gratis adgang. Ukendt = blokeret." msg={msg}>
      <div className={`alert ${label.startsWith("ALLOWED") ? "a-ok" : "a-bad"}`}><b>{label}</b>{snap?.reason ? ` – ${snap.reason}` : ""}</div>
      <div className="grid g2">
        <Card title="Status">
          <div className="kv">
            <div>fal.ai-forbindelse</div><div><Badge s={cfg.fal ? "OK" : "NO"} /></div>
            <div>API-status (saldo)</div><div>{snap?.api_balance != null ? <Badge s="OK" /> : <Badge s="UNKNOWN" />}</div>
            <div>Valgt model</div><div className="mono">{s.fal_video_endpoint}</div>
            <div>Aktuel modelpris</div><div>{ep?.unit_price != null ? `${usd(ep.unit_price, 4)} / ${ep.unit} · est. ${usd(Number(ep.unit_price) * Number(ep.expected_units))} pr. video` : "UKENDT"}</div>
            <div>Gratis adgang</div><div><Badge s={snap?.free_access ?? "UNKNOWN"} /></div>
            <div>API-saldo</div><div>{snap?.api_balance != null ? usd(snap.api_balance, 2) : "Ikke verificerbar"}</div>
            <div>Gratis saldo (verificeret)</div><div>{snap?.free_remaining != null ? usd(snap.free_remaining, 2) : "–"}</div>
            <div>Seneste pristjek</div><div>{formatCph(ep?.price_checked_at)}</div>
            <div>Seneste adgangstjek</div><div>{formatCph(snap?.created_at)}</div>
            <div>Generering</div><div>{s.fal_generation_enabled && label.startsWith("ALLOWED") ? <Badge s="ALLOWED" /> : <Badge s="BLOCKED" />}</div>
            <div>Nødstop</div><div>{s.emergency_stop ? <Badge s="BLOCKED" /> : <Badge s="OK" />}</div>
            <div>Budgetspærre (betalt)</div><div>0 USD (hårdkodet)</div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <form action={runFreeAccessCheck}><input type="hidden" name="back" value="/protection" /><button className="primary">Kontrollér nu</button></form>
            <form action={toggleEmergencyStop}><input type="hidden" name="back" value="/protection" /><input type="hidden" name="on" value={s.emergency_stop ? "false" : "true"} />
              <button className={s.emergency_stop ? "" : "danger"}>{s.emergency_stop ? "Deaktivér nødstop" : "NØDSTOP"}</button></form>
          </div>
        </Card>
        <div>
          <Card title="Sådan verificeres gratis adgang">
            <p className="small">fal.ai's API viser kun én samlet saldo og skelner ikke mellem gratis kampagnecredits og købte credits. Derfor kræver systemet <b>alle</b> disse betingelser:</p>
            <ol className="small">
              <li>Prisen for endpointet er hentet live (&lt; 24 t) og har en kendt enhed.</li>
              <li>Saldoen kan læses (kræver <span className="mono">FAL_ADMIN_KEY</span>).</li>
              <li>Du har registreret hvor mange <b>gratis</b> credits du har fået (nedenfor).</li>
              <li>API-saldoen er <b>ikke højere</b> end de resterende gratis credits – ellers kan købte credits blive brugt, og alt blokeres.</li>
              <li>Prisen dækkes fuldt af de resterende gratis credits.</li>
              <li>Du har bekræftet at auto top-up er slået fra i fal.ai.</li>
              <li>Generering er slået til, nødstop er fra, dagligt loft ikke nået.</li>
            </ol>
          </Card>
          <Card title="Registrér gratis credits">
            {att ? (
              <div className="small" style={{ marginBottom: 8 }}>
                Registreret: <b>{usd(att.amount_usd, 2)}</b> ({formatCph(att.attested_at)}){att.expires_at ? `, udløber ${formatCph(att.expires_at, false)}` : ""}. {att.note}
                <form action={clearAttestation}><button style={{ marginTop: 6 }}>Fjern registrering</button></form>
              </div>
            ) : null}
            <form action={saveAttestation}>
              <label>Gratis credits modtaget (USD)</label>
              <input name="amount_usd" type="number" step="0.01" min="0.01" required />
              <label>Udløbsdato (valgfri)</label>
              <input name="expires_at" type="date" />
              <label>Note (fx kampagne/kilde)</label>
              <input name="note" />
              <label className="row small"><input type="checkbox" name="confirm" /> Jeg bekræfter at beløbet er gratis credits fra fal.ai, og at jeg ikke har købt credits på kontoen.</label>
              <div style={{ marginTop: 8 }}><button>Gem registrering</button></div>
            </form>
          </Card>
          <Card title="Spærrer">
            <form action={saveSettings}>
              <input type="hidden" name="_keys" value="fal_generation_enabled,fal_auto_topup_disabled_confirmed" />
              <input type="hidden" name="back" value="/protection" />
              <label className="row"><input type="checkbox" name="fal_generation_enabled" defaultChecked={s.fal_generation_enabled} /> Generering slået til (kun med verificeret gratis adgang)</label>
              <label className="row"><input type="checkbox" name="fal_auto_topup_disabled_confirmed" defaultChecked={s.fal_auto_topup_disabled_confirmed} /> Jeg har slået auto top-up / auto-reload FRA i fal.ai → Billing</label>
              <div style={{ marginTop: 8 }}><button className="primary">Gem</button></div>
            </form>
          </Card>
        </div>
      </div>
      <Card title="Alle genereringsforsøg og kontroller (fal_usage_logs)">
        <table>
          <thead><tr><th>Tid</th><th>Handling</th><th>Endpoint</th><th>Tilladt</th><th className="num">Est.</th><th className="num">Saldo</th><th>Begrundelse</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="small">{formatCph(l.created_at)}</td><td>{l.action}</td><td className="mono">{l.endpoint_id ?? "–"}</td>
                <td>{l.allowed === null ? "–" : l.allowed ? <Badge s="YES" /> : <Badge s="NO" />}</td>
                <td className="num">{usd(l.estimated_cost_usd)}</td><td className="num">{usd(l.balance_before, 2)}</td><td className="small">{l.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </Page>
  );
}
