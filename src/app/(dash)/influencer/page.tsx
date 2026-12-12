import { Page, Card } from "@/components/ui";
import { rows } from "@/lib/safe";
import { getActiveProfile } from "@/lib/pipeline/influencer";
import { saveProfile, deleteAsset, makeReferenceImage, uploadReferenceImage, choosePrimaryReference } from "../../actions";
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
    <Page title="Kelly – AI-influencer" sub="Én fast identitet, der genbruges i alle videoer" msg={msg}>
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
          <Card title="Billede af influenceren">
            <p className="small muted">Hovedbilledet bruges i alle videoer, så ansigtet er det samme hver gang.</p>
            <div className="refgrid">
              {assets.map((a) => (
                <div key={a.id} className={`refcard${a.is_primary ? " primary" : ""}`}>
                  <img src={a.url} alt="" />
                  <div className="row small" style={{ justifyContent: "space-between" }}>
                    {a.is_primary ? <b>✓ Hovedbillede</b> : (
                      <form action={choosePrimaryReference}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value="/influencer" /><button>Brug</button></form>
                    )}
                    <form action={deleteAsset}><input type="hidden" name="id" value={a.id} /><button>Slet</button></form>
                  </div>
                </div>
              ))}
            </div>
            {!assets.length ? <p className="alert a-warn small">Intet billede endnu – lav et gratis med knappen herunder.</p> : null}
            <div className="row" style={{ marginTop: 10 }}>
              <form action={makeReferenceImage}><button className="primary">✨ Lav nyt billede gratis</button></form>
            </div>
            <form action={uploadReferenceImage} style={{ marginTop: 10 }}>
              <input type="hidden" name="back" value="/influencer" />
              <label htmlFor="file">…eller upload dit eget (portræt, lodret)</label>
              <div className="row"><input id="file" name="file" type="file" accept="image/*" required /><button>Upload</button></div>
            </form>
          </Card>
          <Card title="Stemme">
            <p className="small">Dansk AI-stemme (gratis via Hugging Face). Vælg kvinde/mand under <a href="/ai">Video &amp; AI</a>.</p>
          </Card>
        </div>
      </div>
    </Page>
  );
}
