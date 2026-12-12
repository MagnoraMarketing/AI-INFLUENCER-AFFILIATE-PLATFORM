-- Kelly er platformens faste AI-influencer (dansk mor/lifestyle – passer til baby- og børneprodukter).
-- Avataren er genereret gratis med FLUX.1 på Hugging Face og ligger i public/avatars/.
UPDATE influencer_profiles SET
  name = 'Kelly',
  age = 29,
  face_description = '29-årig dansk mor og lifestyle-influencer, ovalt ansigt, lyse hasselnøddebrune øjne, varmt og ægte smil, naturlig let makeup, små guldøreringe, venligt og troværdigt udtryk',
  hair_description = 'Langt honningblondt hår i en løs, lav hestehale med enkelte løse lokker omkring ansigtet',
  visual_identity = 'Fotorealistisk, naturligt dagslys, lyst skandinavisk børneværelse med lyst egetræ, linnedgardiner, trælegetøj og fåreskind, håndholdt smartphone-æstetik, 9:16 lodret, ingen filtre, ægte hudtekstur',
  style_description = 'Afslappet skandinavisk mor-stil: cremefarvet ribstrikket cardigan over hvid t-shirt, lyse jeans, enkle guldsmykker',
  personality = 'Jordnær, varm og ærlig mor, der deler gode fund til baby- og børnehverdagen. Overdriver aldrig og siger tydeligt, hvad hun ved, og hvad hun ikke ved.',
  seed = 424242,
  updated_at = now()
WHERE is_active AND name <> 'Kelly';

-- Kelly-billederne bliver hovedbillede for den aktive profil (eksisterende billeder bevares, men er ikke længere primære).
UPDATE influencer_assets SET is_primary = false
WHERE kind = 'reference_image'
  AND profile_id IN (SELECT id FROM influencer_profiles WHERE is_active AND name = 'Kelly')
  AND NOT EXISTS (SELECT 1 FROM influencer_assets a WHERE a.url = '/avatars/kelly.jpg');

INSERT INTO influencer_assets (profile_id, kind, url, description, is_primary)
SELECT p.id, 'reference_image', v.url, v.descr, v.primary_flag
FROM influencer_profiles p
CROSS JOIN (VALUES ('/avatars/kelly.jpg', 'Kelly – fast avatar (FLUX.1, Hugging Face)', true),
                   ('/avatars/kelly-2.jpg', 'Kelly – alternativ (FLUX.1, Hugging Face)', false)) AS v(url, descr, primary_flag)
WHERE p.is_active AND p.name = 'Kelly'
  AND NOT EXISTS (SELECT 1 FROM influencer_assets a WHERE a.profile_id = p.id AND a.url = v.url);
