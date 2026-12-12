import { one, query } from "../db";
import { DEFAULT_PERSONA, Persona } from "../content/persona";
import { hfImage } from "../hf/service";
import { saveMedia } from "../media/store";
import { toJpeg } from "../video/ffmpeg";

/** Henter aktiv influencer; opretter standardprofilen første gang. */
export async function getActiveProfile(): Promise<Persona & { id: number }> {
  let p = await one<any>("SELECT * FROM influencer_profiles WHERE is_active ORDER BY id LIMIT 1");
  if (!p) {
    p = await one<any>(
      `INSERT INTO influencer_profiles (name, age, face_description, hair_description, visual_identity, style_description,
         voice_profile, personality, communication_style, disclosure_text, seed)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11) RETURNING *`,
      [
        DEFAULT_PERSONA.name,
        DEFAULT_PERSONA.age,
        DEFAULT_PERSONA.face_description,
        DEFAULT_PERSONA.hair_description,
        DEFAULT_PERSONA.visual_identity,
        DEFAULT_PERSONA.style_description,
        JSON.stringify(DEFAULT_PERSONA.voice_profile),
        DEFAULT_PERSONA.personality,
        DEFAULT_PERSONA.communication_style,
        DEFAULT_PERSONA.disclosure_text,
        DEFAULT_PERSONA.seed,
      ],
    );
    await addReferenceImage(p.id, DEFAULT_PERSONA.avatar_url, "Kelly – fast avatar (FLUX.1, Hugging Face)", true);
  }
  return p as Persona & { id: number };
}

export async function primaryReferenceImage(profileId: number): Promise<string | null> {
  const a = await one<any>(
    `SELECT url FROM influencer_assets WHERE profile_id=$1 AND kind='reference_image' ORDER BY is_primary DESC, id LIMIT 1`,
    [profileId],
  );
  return a?.url ?? null;
}

export async function addReferenceImage(profileId: number, url: string, description: string | null, primary: boolean, mediaId: number | null = null) {
  if (primary) await query("UPDATE influencer_assets SET is_primary=false WHERE profile_id=$1 AND kind='reference_image'", [profileId]);
  await query(
    `INSERT INTO influencer_assets (profile_id, kind, url, media_id, description, is_primary) VALUES ($1,'reference_image',$2,$3,$4,$5)`,
    [profileId, url, mediaId, description, primary],
  );
}

export async function setPrimaryReference(assetId: number) {
  const a = await one<any>("SELECT profile_id FROM influencer_assets WHERE id=$1", [assetId]);
  if (!a) return;
  await query("UPDATE influencer_assets SET is_primary=(id=$1) WHERE profile_id=$2 AND kind='reference_image'", [assetId, a.profile_id]);
}

/** Engelsk billedprompt (FLUX forstår engelsk bedst) – samme identitet som persona-beskrivelsen. */
export function referencePrompt(extra = "") {
  return (
    "Photorealistic smartphone photo, vertical portrait. Kelly, a 29-year-old Danish mother and lifestyle influencer, warm genuine smile, " +
    "long honey-blonde hair in a loose low ponytail with a few face-framing strands, light hazel eyes, soft natural makeup, small gold hoop earrings, " +
    "wearing a cream ribbed knit cardigan over a white t-shirt. She sits on a light oak floor in a bright Scandinavian nursery with linen curtains, " +
    "wooden toys and a soft sheepskin rug, natural window daylight, looking directly at the camera, friendly and trustworthy. " +
    "Realistic skin texture, shallow depth of field, no filters, no text, no logos. " +
    extra
  ).trim();
}

/** Laver et nyt referencebillede af influenceren gratis (FLUX via Hugging Face) og gør det til hovedbillede. */
export async function generateReferenceImage(extra = "") {
  const profile = await getActiveProfile();
  const img = await toJpeg(await hfImage(referencePrompt(extra)));
  const media = await saveMedia(img, { kind: "reference", mime: "image/jpeg" });
  await addReferenceImage(profile.id, media.url, "Genereret gratis med FLUX.1 (Hugging Face)", true, media.id);
  return media;
}
