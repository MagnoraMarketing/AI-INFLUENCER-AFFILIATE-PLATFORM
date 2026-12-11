import { Page, Card } from "@/components/ui";
import { rows } from "@/lib/safe";
import { getActiveProfile } from "@/lib/pipeline/influencer";
import { saveProfile, addReference, deleteAsset } from "../../actions";
import { buildVideoPrompt } from "@/lib/content/script";
import { DEFAULT_PERSONA } from "@/lib/content/persona";

export default async function Influencer({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  let p: any = DEFAULT_PERSONA;
  try {
    p = await getActiveProfile();
  } catch {}
  const assets = p.id ? await rows<any>("SELECT * FROM influencer_assets WHERE profile_id=$1 ORDER BY is_primary DESC, id", [p.id]) : [];
  const field = (name: string, label: string, area = true) => (
    <>
      <label htmlFor={name}>{label}</label>
      {area ? <textarea id={name} name={name} rows={3} defaultValue={p[name]} /> : <input id={name} name={name} defaultValue={p[name]} />}
    </>
  );
  return (
    <Page title="AI Influencer" sub="Én fast identitet, der genbruges i alle videoer" msg={msg}>
      <div className="alert a-info">
        Influenceren er AI-genereret. Alt indhold markeres som AI-genereret (TikTok <span className="mono">is_aigc</span>) og som reklame.
        Hun påstår aldrig at have testet produkter.
      </div>
      <div className="grid g2">
        <Card title="Identitet">
          <form action={saveProfile}>
            {field("name", "Navn", false)}
            <label htmlFor="age">Alder (25–30)</label>
            <input id="age" name="age" type="number" min={25} max={30} defaultValue={p.age} />
            {field("face_description", "Ansigtsbeskrivelse")}
            {field("hair_description", "Frisure")}
            {field("visual_identity", "Visuel identitet")}
            {field("style_description", "Stil / tøj")}
            {field("personality", "Personlighed")}
            {field("communication_style", "Kommunikationsstil")}
            {field("disclosure_text", "Disclosure-tekst", false)}
            <div style={{ marginTop: 12 }}><button className="primary">Gem profil</button></div>
          </form>
        </Card>
        <div>
          <Card title="Referencebilleder">
            <p className="small muted">Image-to-video kræver et primært referencebillede (fotorealistisk portræt, 9:16). Brug fx et billede genereret med FLUX PuLID eller et licenseret billede. Samme billede bruges i alle videoer = fast ansigt.</p>
            {assets.map((a) => (
              <div key={a.id} className="row" style={{ marginBottom: 8 }}>
                <img src={a.url} alt="" className="thumb" style={{ width: 64, height: 96 }} />
                <div style={{ flex: 1 }}>
                  <div className="small">{a.is_primary ? <b>Primær</b> : null} {a.description}</div>
                  <div className="small mono muted" style={{ wordBreak: "break-all" }}>{a.url.slice(0, 80)}</div>
                </div>
                <form action={deleteAsset}><input type="hidden" name="id" value={a.id} /><button>Slet</button></form>
              </div>
            ))}
            <form action={addReference}>
              <label htmlFor="url">Billed-URL (https)</label>
              <input id="url" name="url" required placeholder="https://…" />
              <label htmlFor="description">Beskrivelse</label>
              <input id="description" name="description" />
              <label className="row"><input type="checkbox" name="primary" defaultChecked /> Primært referencebillede</label>
              <div style={{ marginTop: 8 }}><button>Tilføj</button></div>
            </form>
          </Card>
          <Card title="Stemmeprofil">
            <pre>{JSON.stringify(p.voice_profile, null, 2)}</pre>
            <p className="small muted">Stemme-ID og model sættes under System → Indstillinger. Kun ElevenLabs gratis-tier bruges.</p>
          </Card>
          <Card title="Eksempel på videoprompt">
            <pre>{buildVideoPrompt(p, { product: "et produkt", scene: "i en lys skandinavisk stue", camera: "selfie-vinkel", style: "hverdagsscene" })}</pre>
          </Card>
        </div>
      </div>
    </Page>
  );
}
