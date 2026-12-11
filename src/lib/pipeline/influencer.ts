import { one, query } from "../db";
import { DEFAULT_PERSONA, Persona } from "../content/persona";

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

export async function addReferenceImage(profileId: number, url: string, description: string | null, primary: boolean, storageKey: string | null = null) {
  if (primary) await query("UPDATE influencer_assets SET is_primary=false WHERE profile_id=$1 AND kind='reference_image'", [profileId]);
  await query(
    `INSERT INTO influencer_assets (profile_id, kind, url, storage_key, description, is_primary) VALUES ($1,'reference_image',$2,$3,$4,$5)`,
    [profileId, url, storageKey, description, primary],
  );
}
