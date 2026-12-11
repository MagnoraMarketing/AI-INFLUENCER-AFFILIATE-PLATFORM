import { Page, Card, Badge } from "@/components/ui";
import { rows } from "@/lib/safe";
import { configStatus, appUrl } from "@/lib/env";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { disconnectTikTok, saveSettings } from "../../actions";
import { TIKTOK_SCOPES } from "@/lib/tiktok/api";

export default async function TikTok({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string; connected?: string }> }) {
  const { msg, error, connected } = await searchParams;
  const cfg = configStatus();
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  const accounts = await rows<any>("SELECT id, open_id, display_name, avatar_url, scopes, access_expires_at, refresh_expires_at, is_active, creator_info FROM tiktok_accounts ORDER BY updated_at DESC");
  return (
    <Page title="TikTok Integration" sub="Officiel Content Posting API (Direct Post) + Login Kit. Ingen browserbots." msg={msg}>
      {error ? <div className="alert a-bad">TikTok: {error === "missing_keys" ? "TIKTOK_CLIENT_KEY/SECRET mangler i Vercel" : error}</div> : null}
      {connected ? <div className="alert a-ok">TikTok-konto forbundet.</div> : null}
      <div className="grid g2">
        <Card title="App-opsætning (TikTok Developer Portal)">
          <ol className="small">
            <li>Opret en app på developers.tiktok.com og tilføj produkterne <b>Login Kit</b> og <b>Content Posting API</b> (slå <b>Direct Post</b> til).</li>
            <li>Redirect URI: <span className="mono">{appUrl()}/api/tiktok/callback</span></li>
            <li>Scopes: <span className="mono">{TIKTOK_SCOPES.join(", ")}</span></li>
            <li>Privacy policy: <span className="mono">{appUrl()}/privacy</span> · Terms: <span className="mono">{appUrl()}/terms</span></li>
            <li>Sæt <span className="mono">TIKTOK_CLIENT_KEY</span> og <span className="mono">TIKTOK_CLIENT_SECRET</span> i Vercel.</li>
            <li>Uauditerede apps kan kun poste <b>SELF_ONLY</b>. Indsend appen til audit for offentlige opslag.</li>
          </ol>
          <div className="kv">
            <div>Client key/secret</div><div><Badge s={cfg.tiktok ? "OK" : "NO"} /></div>
            <div>App-audit</div><div>{s.tiktok_app_audited ? <Badge s="YES" /> : <Badge s="WAITING_FOR_APPROVAL" />}</div>
          </div>
          <div style={{ marginTop: 12 }}><a className="btn" href="/api/tiktok/connect">Forbind TikTok-konto</a></div>
        </Card>
        <Card title="Indstillinger">
          <form action={saveSettings}>
            <input type="hidden" name="_keys" value="tiktok_app_audited,tiktok_default_privacy,tiktok_require_manual_approval" />
            <input type="hidden" name="back" value="/tiktok" />
            <label className="row"><input type="checkbox" name="tiktok_app_audited" defaultChecked={s.tiktok_app_audited} /> Appen er godkendt i TikToks audit</label>
            <label>Standard-synlighed</label>
            <select name="tiktok_default_privacy" defaultValue={s.tiktok_default_privacy}>
              {["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"].map((o) => <option key={o}>{o}</option>)}
            </select>
            <label className="row"><input type="checkbox" name="tiktok_require_manual_approval" defaultChecked={s.tiktok_require_manual_approval} disabled /> Manuel godkendelse af hvert opslag (krævet af TikTok)</label>
            <input type="hidden" name="tiktok_require_manual_approval" value="on" />
            <div style={{ marginTop: 10 }}><button className="primary">Gem</button></div>
          </form>
        </Card>
      </div>
      <Card title="Forbundne konti">
        <table>
          <thead><tr><th>Konto</th><th>Scopes</th><th>Token udløber</th><th>Privacy-muligheder</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="row">{a.avatar_url ? <img src={a.avatar_url} alt="" className="thumb" style={{ borderRadius: 99 }} /> : null}{a.display_name ?? a.open_id.slice(0, 8)}</td>
                <td className="small mono">{a.scopes}</td>
                <td className="small">{formatCph(a.access_expires_at)}<div className="muted">refresh: {formatCph(a.refresh_expires_at, false)}</div></td>
                <td className="small">{a.creator_info?.privacy_level_options?.join(", ") ?? "hentes ved første opslag"}</td>
                <td>{a.is_active ? <Badge s="OK" /> : <Badge s="BLOCKED" />}</td>
                <td>{a.is_active ? <form action={disconnectTikTok}><input type="hidden" name="id" value={a.id} /><button>Afbryd</button></form> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!accounts.length ? <p className="muted">Ingen konto forbundet.</p> : null}
      </Card>
    </Page>
  );
}
