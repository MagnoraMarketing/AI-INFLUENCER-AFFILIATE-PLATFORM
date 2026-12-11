// Genererer SRT-undertekster ud fra tekst (≈2,6 ord/sek. dansk taletempo).
function ts(sec: number): string {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

export function buildSrt(text: string, wordsPerSecond = 2.6, maxWords = 6): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const cues: string[] = [];
  let t = 0;
  let i = 0;
  let n = 1;
  while (i < words.length) {
    let chunk = words.slice(i, i + maxWords);
    const stop = chunk.findIndex((w) => /[.!?]$/.test(w));
    if (stop >= 0 && stop < chunk.length - 1) chunk = chunk.slice(0, stop + 1);
    const dur = Math.max(1, chunk.length / wordsPerSecond);
    cues.push(`${n}\n${ts(t)} --> ${ts(t + dur)}\n${chunk.join(" ")}\n`);
    t += dur;
    i += chunk.length;
    n++;
  }
  return cues.join("\n");
}
