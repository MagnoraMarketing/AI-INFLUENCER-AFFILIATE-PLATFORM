import { Page, Card, Badge } from "@/components/ui";
import { rows } from "@/lib/safe";
import { formatCph } from "@/lib/time";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { checkHf, type HfStatus } from "@/lib/hf/service";
import {
  saveHfToken, removeHfToken, runHfCheck, makeReferenceImage, uploadReferenceImage, makeTestVideo, saveSettings,
} from "../../actions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function AiPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  let s = DEFAULT_SETTINGS;
  try { s = await getSettings(); } catch {}
  let st: HfStatus | null = null;
  try { st = await checkHf(); } catch {}
  const envToken = !!process.env.HF_TOKEN;
  const ref = (await rows<any>(
    `SELECT a.id, a.url FROM influencer_assets a JOIN influencer_profiles p ON p.id=a.profile_id
     WHERE p.is_active AND a.kind='reference_image' ORDER BY a.is_primary DESC, a.id DESC LIMIT 1`,
  ))[0];
  const logs = await rows<any>(
    "SELECT created_at, model, action, reason, seconds FROM generation_logs ORDER BY id DESC LIMIT 12",
  );
  const lastVideo = (await rows<any>(
    `SELECT v.url, p.title FROM video_assets v JOIN video_projects p ON p.id=v.video_project_id
     WHERE v.kind='final' ORDER BY v.id DESC LIMIT 1`,
  ))[0];

  const connected = !!st?.connected;
  const free = connected && !st!.account!.canPay;
  const step1 = free;
  const step2 = !!ref;
  const step3 = !!s.auto_video;
  const used = st?.runsLast24h ?? 0;
  const max = st?.maxRuns ?? Number(s.hf_max_runs_per_day);

  return (
    <Page title="Video & AI" sub="Gratis video, stemme og billeder via Hugging Face – 0 kr." msg={msg}>
      <div className="grid g2">
        <div>
          <Card title="Kom i gang – 3 trin">
            <div className="steps">
              <div className="step">
                <div className={`stepnum${step1 ? " ok" : ""}`}>{step1 ? "✓" : "1"}</div>
                <div className="stepbody">
                  <b className="big">Forbind Hugging Face (gratis)</b>
                  {connected ? (
                    <>
                      <p className="small">
                        Forbundet som <b>{st!.account!.name}</b>{" "}
                        {free ? <Badge s="GRATIS KONTO" /> : <Badge s="BLOCKED" />}
                      </p>
                      {!free ? (
                        <p className="alert a-bad small">
                          Kontoen har en betalingsmetode (eller Pro). For at garantere 0 kr. er generering spærret. Brug en gratis konto
                          uden kort.
                        </p>
                      ) : null}
                      {envToken ? (
                        <p className="small muted">Token kommer fra HF_TOKEN i Vercel.</p>
                      ) : (
                        <form action={removeHfToken}><button>Afbryd</button></form>
                      )}
                    </>
                  ) : (
                    <>
                      <ol className="small">
                        <li>Opret en gratis konto på <a href="https://huggingface.co/join" target="_blank">huggingface.co</a> (intet kort).</li>
                        <li>Gå til <a href="https://huggingface.co/settings/tokens/new?tokenType=read" target="_blank">Access Tokens</a> og lav et <b>Read</b>-token.</li>
                        <li>Indsæt det her:</li>
                      </ol>
                      <form action={saveHfToken} className="row">
                        <input name="token" type="password" placeholder="hf_…" autoComplete="off" required />
                        <button className="primary">Forbind</button>
                      </form>
                      {st && !connected && st.reasons.length ? <p className="small muted">{st.reasons.join(" ")}</p> : null}
                    </>
                  )}
                </div>
              </div>

              <div className="step">
                <div className={`stepnum${step2 ? " ok" : ""}`}>{step2 ? "✓" : "2"}</div>
                <div className="stepbody">
                  <b className="big">Billede af influenceren</b>
                  <div className="row" style={{ alignItems: "flex-start", gap: 12, marginTop: 6 }}>
                    {ref ? <img src={ref.url} alt="Freja" style={{ width: 90, aspectRatio: "9/16", objectFit: "cover", borderRadius: 8 }} /> : null}
                    <div style={{ flex: 1 }}>
                      <p className="small muted">Samme ansigt bruges i alle videoer.</p>
                      <form action={makeReferenceImage}><button className="primary" disabled={!free}>✨ Lav billede gratis</button></form>
                      <form action={uploadReferenceImage} className="row" style={{ marginTop: 8 }}>
                        <input name="file" type="file" accept="image/*" required />
                        <button>Upload eget</button>
                      </form>
                      <p className="small"><a href="/influencer">Se alle billeder og personlighed →</a></p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="step">
                <div className={`stepnum${step3 ? " ok" : ""}`}>{step3 ? "✓" : "3"}</div>
                <div className="stepbody">
                  <b className="big">Automatik</b>
                  <form action={saveSettings}>
                    <input type="hidden" name="_keys" value="auto_video,videos_per_day,voice" />
                    <input type="hidden" name="back" value="/ai" />
                    <label className="switch"><input type="checkbox" name="auto_video" defaultChecked={!!s.auto_video} /> Lav videoer automatisk hver dag</label>
                    <div className="grid g2" style={{ marginTop: 8 }}>
                      <div>
                        <label htmlFor="vpd">Videoer pr. dag</label>
                        <select id="vpd" name="videos_per_day" defaultValue={String(s.videos_per_day)}>
                          <option value="1">1 video (kl. 09)</option>
                          <option value="2">2 videoer (kl. 09 og 17)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="voice">Stemme</label>
                        <select id="voice" name="voice" defaultValue={String(s.voice)}>
                          <option value="kvinde">Kvinde</option>
                          <option value="mand">Mand</option>
                        </select>
                      </div>
                    </div>
                    <p className="small muted">Hver video får sit eget produkt – helst fra to forskellige forhandlere.</p>
                    <button className="primary">Gem</button>
                  </form>
                </div>
              </div>
            </div>
          </Card>

          <Card title="Prøv nu">
            <p className="small">Laver én komplet video med dagens bedste produkt: manuskript → dansk stemme → AI-video → undertekster. Tager 2–4 minutter.</p>
            <form action={makeTestVideo}><button className="primary" disabled={!free || !ref}>🎬 Lav testvideo nu</button></form>
            {!free || !ref ? <p className="small muted">Fuldfør trin 1 og 2 først.</p> : null}
            {lastVideo ? (
              <div className="preview" style={{ marginTop: 10 }}>
                <p className="small"><b>Seneste video:</b> {lastVideo.title}</p>
                <video src={lastVideo.url} controls playsInline preload="metadata" />
              </div>
            ) : null}
          </Card>
        </div>

        <div>
          <Card title="Gratis-beskyttelse" right={<form action={runHfCheck}><button>Tjek nu</button></form>}>
            <p className="big"><Badge s={st?.allowed ? "OK" : "BLOCKED"} /> <b>{st?.label ?? "UKENDT"}</b></p>
            {st && st.reasons.length ? <p className="small">{st.reasons.join(" ")}</p> : null}
            <label>Brugt i dag (sikkerhedsloft)</label>
            <div className="bar"><span style={{ width: `${Math.min(100, (used / Math.max(1, max)) * 100)}%` }} /></div>
            <p className="small">{used} af {max} GPU-kald de sidste 24 timer · 2 videoer ≈ 4 kald</p>
            {s.hf_quota_wait_until ? <p className="alert a-warn small">Dagens gratis kvote er brugt – fortsætter {formatCph(s.hf_quota_wait_until)}.</p> : null}
            <ul className="small">
              <li>Bruger kun gratis Hugging Face ZeroGPU – ingen betaling er mulig.</li>
              <li>Spærrer automatisk, hvis kontoen har kort/Pro.</li>
              <li>Når kvoten er brugt, venter videoen til næste dag.</li>
              <li>Nødstop findes under <a href="/system">System Logs</a>.</li>
            </ul>
          </Card>

          <Card title="Seneste AI-kald">
            {logs.length ? (
              <table className="small">
                <tbody>
                  {logs.map((l, i) => (
                    <tr key={i}>
                      <td>{formatCph(l.created_at)}</td>
                      <td>{l.model}</td>
                      <td><Badge s={l.action} /></td>
                      <td>{l.seconds ? `${Number(l.seconds).toFixed(0)} s` : ""} {l.reason ? <span className="muted">{String(l.reason).slice(0, 80)}</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="small muted">Ingen endnu.</p>}
          </Card>

          <details className="card">
            <summary><b>Avanceret</b></summary>
            <form action={saveSettings} style={{ marginTop: 10 }}>
              <input type="hidden" name="_keys" value="clip_seconds,hf_max_runs_per_day,hf_video_space,hf_tts_space,hf_image_space" />
              <input type="hidden" name="back" value="/ai" />
              <label>Klip-længde (2–5 sek., kortere = mindre kvote)</label>
              <input name="clip_seconds" type="number" min={2} max={5} step={1} defaultValue={s.clip_seconds} />
              <label>Maks GPU-kald pr. døgn</label>
              <input name="hf_max_runs_per_day" type="number" min={1} max={20} defaultValue={s.hf_max_runs_per_day} />
              <label>Video-Space (Wan 2.2)</label>
              <input name="hf_video_space" defaultValue={s.hf_video_space} />
              <label>Stemme-Space (Chatterbox)</label>
              <input name="hf_tts_space" defaultValue={s.hf_tts_space} />
              <label>Billede-Space (FLUX)</label>
              <input name="hf_image_space" defaultValue={s.hf_image_space} />
              <button style={{ marginTop: 8 }}>Gem</button>
            </form>
          </details>
        </div>
      </div>
    </Page>
  );
}
