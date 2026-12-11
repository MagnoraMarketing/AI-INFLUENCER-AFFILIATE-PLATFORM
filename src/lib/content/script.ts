// Dansk manuskriptgenerator (skabelonbaseret, 0 kr, deterministisk).
// Påstår aldrig personlig test/brug. Indeholder altid reklamemarkering.
import { rng, hashSeed, pick } from "./rng";
import { classifyCategory, CategoryKey, CATEGORY_SCENES } from "./categories";
import { Persona } from "./persona";
import { buildSrt } from "./subtitles";

export interface ScriptProduct {
  id: number | string;
  name: string;
  brand?: string | null;
  merchant: string;
  price?: number | null;
  old_price?: number | null;
  category?: string | null;
  description?: string | null;
}

export interface GeneratedScript {
  hook: string;
  hook_style: string;
  body: string;
  cta: string;
  full_text: string;
  subtitles_srt: string;
  camera_angle: string;
  presentation_style: string;
  video_prompt: string;
  caption: string;
  hashtags: string[];
  title: string;
  category: CategoryKey;
  estimated_duration_s: number;
}

const HOOKS: { style: string; make: (p: Ctx) => string }[] = [
  { style: "spørgsmål", make: (c) => `Har du også ledt efter ${c.short} uden at betale for meget?` },
  { style: "pris", make: (c) => (c.discount ? `${c.short} er lige nu sat ${c.discount} ned – og det er derfor, jeg viser den.` : `Under ${c.priceRounded} kroner for ${c.short}? Lad mig vise dig.`) },
  { style: "pov", make: (c) => `POV: Du har fundet ${c.short}, som faktisk passer ind i hverdagen.` },
  { style: "tre-ting", make: (c) => `Tre ting, du skal vide om ${c.short}, før du køber.` },
  { style: "stop-scroll", make: (c) => `Stop lige med at scrolle, hvis du går og overvejer ${c.catWord}.` },
  { style: "fund", make: (c) => `Dagens fund fra ${c.merchant}: ${c.short}.` },
  { style: "ærlig", make: (c) => `Okay, ærligt: Jeg har ikke selv prøvet ${c.short}, men specifikationerne fangede mig.` },
];

const CAMERA = [
  "selfie-vinkel, håndholdt, i øjenhøjde",
  "medium close-up, kameraet står på bordet",
  "over-skulder-shot mod produktet, derefter tilbage til ansigtet",
  "langsomt push-in fra halvtotal til close-up",
  "statisk stativ-shot, hun holder produktet op mod kameraet",
];

const PRESENTATION = ["unboxing-stil", "hurtig gennemgang", "før-du-køber-guide", "hverdagsscene", "sammenligning af nøglefakta"];

const CAT_WORDS: Record<CategoryKey, string> = {
  beauty: "ny makeup",
  skincare: "ny hudpleje",
  fashion: "nyt tøj",
  accessories: "en ny accessory",
  home: "noget nyt til hjemmet",
  electronics: "ny elektronik",
  gadgets: "en smart gadget",
  lifestyle: "noget nyt til hverdagen",
  kitchen: "noget nyt til køkkenet",
  personal_care: "nye plejeprodukter",
  other: "et godt køb",
};

interface Ctx {
  short: string;
  merchant: string;
  priceRounded: string;
  discount: string | null;
  catWord: string;
}

function shortName(name: string, brand?: string | null): string {
  let n = name.replace(/\s+/g, " ").trim();
  if (n.length > 48) n = n.slice(0, 48).replace(/\s+\S*$/, "");
  if (brand && !n.toLowerCase().includes(brand.toLowerCase()) && n.length + brand.length < 56) n = `${brand} ${n}`;
  return n;
}

export function formatDkk(v: number): string {
  return new Intl.NumberFormat("da-DK", { maximumFractionDigits: v % 1 === 0 ? 0 : 2 }).format(v);
}

function factsFromDescription(desc: string | null | undefined, r: () => number): string[] {
  if (!desc) return [];
  const clean = desc
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20 && s.length < 160 && !/https?:|www\./i.test(s));
  const out: string[] = [];
  const pool = [...sentences];
  while (out.length < 2 && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}

export function generateScript(p: ScriptProduct, persona: Persona, opts: { variant?: number; slotIso?: string } = {}): GeneratedScript {
  const seed = hashSeed(String(p.id), opts.variant ?? 0, opts.slotIso ?? "");
  const r = rng(seed);
  const category = classifyCategory(p.category, p.name, p.description);
  const price = p.price != null ? Number(p.price) : null;
  const old = p.old_price != null ? Number(p.old_price) : null;
  const discount = price && old && old > price ? `${Math.round(((old - price) / old) * 100)} procent` : null;
  const ctx: Ctx = {
    short: shortName(p.name, p.brand),
    merchant: p.merchant,
    priceRounded: price ? formatDkk(Math.ceil(price / 10) * 10) : "et par hundrede",
    discount,
    catWord: CAT_WORDS[category],
  };
  const hookDef = pick(r, HOOKS.filter((h) => h.style !== "pris" || price));
  const hook = hookDef.make(ctx);
  const facts = factsFromDescription(p.description, r);

  const bodyParts: string[] = [];
  bodyParts.push(
    pick(r, [
      `Ifølge ${p.merchant} er det her de vigtigste punkter.`,
      `Jeg har kigget produktbeskrivelsen igennem, og her er det, der springer i øjnene.`,
      `Lad os tage fakta først.`,
    ]),
  );
  if (facts.length) bodyParts.push(...facts.map((f) => (/[.!?]$/.test(f) ? f : `${f}.`)));
  else bodyParts.push(`Den hedder ${ctx.short} og forhandles af ${p.merchant}.`);
  if (price) {
    bodyParts.push(
      discount && old
        ? `Prisen er lige nu ${formatDkk(price)} kroner i stedet for ${formatDkk(old)}. Tjek selv, om tilbuddet stadig gælder.`
        : `Prisen er ${formatDkk(price)} kroner, da jeg lavede videoen. Priser kan ændre sig.`,
    );
  }
  bodyParts.push(
    pick(r, [
      "Jeg har ikke selv testet den, så læs anmeldelserne inden du køber.",
      "Husk at tjekke størrelse, materialer og returret, før du slår til.",
      "Jeg siger altid: sammenlign med et par alternativer først.",
    ]),
  );
  const body = bodyParts.join(" ");
  const cta = pick(r, [
    "Linket er i min bio, hvis du vil se den nærmere.",
    "Du finder linket i min bio – og ja, det er et affiliate-link.",
    "Tjek linket i bio og se, om den passer til dig.",
  ]);
  const disclosure = "Annonce.";
  const full_text = `${disclosure} ${hook} ${body} ${cta}`.replace(/\s+/g, " ").trim();
  const words = full_text.split(" ").length;
  const estimated_duration_s = Math.round((words / 2.6) * 10) / 10;

  const camera_angle = pick(r, CAMERA);
  const presentation_style = pick(r, PRESENTATION);
  const scene = pick(r, CATEGORY_SCENES[category]);
  const video_prompt = buildVideoPrompt(persona, { product: ctx.short, scene, camera: camera_angle, style: presentation_style });

  const baseTags = ["#annonce", "#reklame", "#aigenereret", "#dkfund", "#tiktokdanmark"];
  const catTags: Record<CategoryKey, string[]> = {
    beauty: ["#makeupdk", "#beautydk"],
    skincare: ["#hudpleje", "#skincaredk"],
    fashion: ["#modedk", "#outfitdk"],
    accessories: ["#accessories", "#smykker"],
    home: ["#boligindretning", "#hjemmet"],
    electronics: ["#tech", "#elektronik"],
    gadgets: ["#gadgets", "#smartefund"],
    lifestyle: ["#hverdag", "#livsstil"],
    kitchen: ["#køkken", "#madlavning"],
    personal_care: ["#selfcare", "#personligpleje"],
    other: ["#godtfund"],
  };
  const hashtags = [...baseTags, ...catTags[category]];
  const caption = `${hook} ${persona.disclosure_text}. Link i bio. ${hashtags.join(" ")}`.slice(0, 2200);

  return {
    hook,
    hook_style: hookDef.style,
    body,
    cta,
    full_text,
    subtitles_srt: buildSrt(full_text),
    camera_angle,
    presentation_style,
    video_prompt,
    caption,
    hashtags,
    title: `${ctx.short} – ${hookDef.style}`.slice(0, 120),
    category,
    estimated_duration_s,
  };
}

export function buildVideoPrompt(
  persona: Persona,
  v: { product: string; scene: string; camera: string; style: string },
): string {
  return [
    `Vertical 9:16 smartphone video, photorealistic, natural daylight.`,
    `Same woman in every shot: ${persona.face_description}. Hair: ${persona.hair_description}.`,
    `Outfit: ${persona.style_description}.`,
    `She is ${v.scene}, presenting ${v.product} to the camera in a ${v.style} TikTok style, talking naturally and smiling.`,
    `Camera: ${v.camera}. Subtle handheld movement, shallow depth of field, realistic skin texture, no text overlays, no logos distortion.`,
    `Visual identity: ${persona.visual_identity}.`,
  ].join(" ");
}
