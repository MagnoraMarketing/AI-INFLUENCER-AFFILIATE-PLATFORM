export type CategoryKey =
  | "beauty"
  | "skincare"
  | "fashion"
  | "accessories"
  | "home"
  | "electronics"
  | "gadgets"
  | "lifestyle"
  | "kitchen"
  | "personal_care"
  | "other";

const RULES: [CategoryKey, RegExp][] = [
  ["skincare", /hudpleje|serum|creme|ansigt|skin|spf|solcreme|fugtighed|retinol/i],
  ["beauty", /skønhed|makeup|make-up|mascara|læbe|neglelak|parfume|beauty|kosmetik|foundation/i],
  ["personal_care", /personlig pleje|shampoo|balsam|tandbørste|barber|hår|deodorant|bad|krop|wellness/i],
  ["fashion", /mode|tøj|kjole|bukser|jakke|trøje|sko|sneaker|støvle|fashion|strik/i],
  ["accessories", /accessor|taske|smykke|ur\b|ure\b|solbrille|halskæde|øreringe|tørklæde|pung/i],
  ["kitchen", /køkken|gryde|pande|kaffe|blender|airfryer|kniv|bage|madlavning|espresso/i],
  ["home", /bolig|indretning|møbel|lampe|pude|tæppe|sengetøj|plaid|vase|lys|have|hjem/i],
  ["electronics", /elektronik|høretelefon|headset|tv|computer|laptop|tablet|mobil|telefon|højttaler|kamera/i],
  ["gadgets", /gadget|smart|oplader|powerbank|kabel|tracker|drone|led/i],
  ["lifestyle", /livsstil|fitness|træning|yoga|rejse|bøger|hobby|gave|sport|outdoor/i],
];

export function classifyCategory(...texts: (string | null | undefined)[]): CategoryKey {
  const t = texts.filter(Boolean).join(" ");
  for (const [k, re] of RULES) if (re.test(t)) return k;
  return "other";
}

/** Hvor velegnet en kategori er til korte TikTok-videoer for målgruppen (0..1). Estimat. */
export const CATEGORY_VIDEO_FIT: Record<CategoryKey, number> = {
  beauty: 0.95,
  skincare: 0.95,
  fashion: 0.85,
  accessories: 0.8,
  home: 0.8,
  kitchen: 0.85,
  gadgets: 0.9,
  electronics: 0.7,
  lifestyle: 0.75,
  personal_care: 0.8,
  other: 0.4,
};

export const CATEGORY_SCENES: Record<CategoryKey, string[]> = {
  beauty: ["ved et lyst badeværelsesspejl", "ved en makeup-bordplade i dagslys"],
  skincare: ["på et lyst badeværelse om morgenen", "ved vinduet med blødt morgenlys"],
  fashion: ["foran et stort gulvspejl i soveværelset", "i en lys entré klar til at gå ud"],
  accessories: ["ved et lyst sofabord med produktet i hånden", "i en café i København"],
  home: ["i en lys skandinavisk stue", "ved spisebordet i et nordisk indrettet hjem"],
  electronics: ["ved et minimalistisk skrivebord", "i sofaen med produktet i hånden"],
  gadgets: ["ved et lyst køkkenbord", "ved et minimalistisk skrivebord"],
  lifestyle: ["i en lys stue", "udendørs i en dansk park"],
  kitchen: ["i et lyst skandinavisk køkken", "ved køkkenøen med morgenlys"],
  personal_care: ["på et lyst badeværelse", "ved en kommode med spejl"],
  other: ["i en lys skandinavisk stue"],
};
