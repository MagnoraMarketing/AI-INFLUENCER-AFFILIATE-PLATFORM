// Gratis videosamling med ffmpeg direkte i Vercel Functions (ingen betalt tjeneste).
// Binæren kommer fra npm-pakken @ffmpeg-installer/linux-x64 (statisk build med x264, libass, freetype).
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync, accessSync, copyFileSync, chmodSync, constants as fsConstants } from "node:fs";
import os from "node:os";
import path from "node:path";

export function ffmpegPath(): string {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(process.cwd(), "node_modules", "@ffmpeg-installer", "linux-x64", "ffmpeg"),
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    try {
      accessSync(c, fsConstants.X_OK);
      return c;
    } catch {
      // Uden eksekveringsret (fx skippet postinstall): kopiér til /tmp og chmod.
      const tmp = path.join(os.tmpdir(), "ffmpeg-bin");
      try {
        if (!existsSync(tmp)) copyFileSync(c, tmp);
        chmodSync(tmp, 0o755);
        return tmp;
      } catch {}
    }
  }
  return "ffmpeg";
}

export function fontsDir(): string {
  return path.join(process.cwd(), "assets", "fonts");
}

function run(args: string[], timeoutMs = 240_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-nostdin", ...args], { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err) reject(new Error(`ffmpeg fejlede: ${String(stderr).split("\n").filter((l) => !/Fontconfig/.test(l)).slice(-6).join(" | ").slice(0, 600)}`));
      else resolve(String(stderr));
    });
  });
}

async function withTmp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "aiap-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export function parseDuration(stderr: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

export async function probeDuration(file: string): Promise<number | null> {
  // ffmpeg uden output afslutter med fejlkode; varigheden står i stderr alligevel.
  return new Promise((resolve) => {
    execFile(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-i", file], { timeout: 30_000 }, (_e, _o, stderr) => resolve(parseDuration(String(stderr))));
  });
}

/** Sætter flere lydbidder sammen til én AAC-fil (m4a). */
export async function concatAudio(parts: Uint8Array[]): Promise<{ bytes: Uint8Array; duration: number }> {
  return withTmp(async (dir) => {
    const list: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const f = path.join(dir, `p${i}.wav`);
      await fs.writeFile(f, parts[i]);
      list.push(f);
    }
    const out = path.join(dir, "voice.m4a");
    const inputs = list.flatMap((f) => ["-i", f]);
    const filter = `${list.map((_, i) => `[${i}:a]`).join("")}concat=n=${list.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[a]`;
    await run([...inputs, "-filter_complex", filter, "-map", "[a]", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-y", out], 120_000);
    const bytes = new Uint8Array(await fs.readFile(out));
    return { bytes, duration: (await probeDuration(out)) ?? 0 };
  });
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** Deler tekst i korte undertekstlinjer, fordelt efter ordlængde over den faktiske lydvarighed. */
export function buildCues(text: string, totalSeconds: number, maxWords = 6): Cue[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const groups: string[][] = [];
  let i = 0;
  while (i < words.length) {
    let chunk = words.slice(i, i + maxWords);
    const stop = chunk.findIndex((w) => /[.!?,:]$/.test(w));
    if (stop >= 1 && stop < chunk.length - 1) chunk = chunk.slice(0, stop + 1);
    groups.push(chunk);
    i += chunk.length;
  }
  const weight = (g: string[]) => g.reduce((s, w) => s + w.length + 2, 0);
  const total = groups.reduce((s, g) => s + weight(g), 0) || 1;
  let t = 0;
  return groups.map((g) => {
    const d = (weight(g) / total) * totalSeconds;
    const cue = { start: t, end: t + d, text: g.join(" ") };
    t += d;
    return cue;
  });
}

function assTime(sec: number) {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

function assEscape(t: string) {
  return t.replace(/\\/g, "").replace(/[{}]/g, "").replace(/\n/g, "\\N");
}

/** Bryder en linje i to hvis den er lang (læsbarhed på mobil). */
function wrap(t: string, max = 26) {
  if (t.length <= max) return t;
  const words = t.split(" ");
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ").length;
    const b = words.slice(i).join(" ").length;
    if (Math.abs(a - b) < bestDiff) {
      bestDiff = Math.abs(a - b);
      best = i;
    }
  }
  return `${words.slice(0, best).join(" ")}\n${words.slice(best).join(" ")}`;
}

export function buildAss(cues: Cue[], opts: { tag: string; duration: number; cta?: string | null; price?: string | null }): string {
  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Sub,Inter,70,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,6,2,2,70,70,560,1",
    "Style: Tag,Inter,34,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,3,10,0,7,40,40,70,1",
    "Style: Cta,Inter,58,&H00FFFFFF,&H00FFFFFF,&H00000000,&HB0222222,-1,0,0,0,100,100,0,0,3,22,0,2,90,90,300,1",
    "Style: Price,Inter,44,&H00FFFFFF,&H00FFFFFF,&H00DB5B3B,&H00DB5B3B,-1,0,0,0,100,100,0,0,3,14,0,9,40,46,470,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 2,${assTime(0)},${assTime(opts.duration + 1)},Tag,,0,0,0,,${assEscape(opts.tag)}`,
    ...cues.map((c) => `Dialogue: 1,${assTime(c.start)},${assTime(c.end)},Sub,,0,0,0,,${assEscape(wrap(c.text))}`),
  ];
  if (opts.price) lines.push(`Dialogue: 2,${assTime(1.2)},${assTime(opts.duration + 1)},Price,,0,0,0,,${assEscape(opts.price)}`);
  if (opts.cta) lines.push(`Dialogue: 0,${assTime(Math.max(0, opts.duration - 3.5))},${assTime(opts.duration + 1)},Cta,,0,0,0,,${assEscape(wrap(opts.cta, 30))}`);
  return lines.join("\n") + "\n";
}

export interface ComposeInput {
  clip: Uint8Array; // AI-klip (fx 480x832, 16 fps)
  audio: Uint8Array | null; // voiceover (m4a/wav) eller null
  text: string; // manuskript til undertekster
  tag: string; // fx "AI-genereret · Annonce"
  cta?: string | null;
  minSeconds?: number;
  productImage?: Uint8Array | null; // produktbillede (JPEG) vises som kort øverst til højre
  price?: string | null; // fx "499 kr." vises under produktkortet
}

/**
 * Laver en TikTok-klar MP4: 1080×1920, 30 fps, H.264 + AAC, med brændte undertekster.
 * Klippet afspilles frem/tilbage i loop, så det dækker hele voiceoveren.
 */
export async function composeTikTok(input: ComposeInput): Promise<{ bytes: Uint8Array; duration: number }> {
  return withTmp(async (dir) => {
    const clip = path.join(dir, "clip.mp4");
    await fs.writeFile(clip, input.clip);
    let audioFile: string | null = null;
    let duration = input.minSeconds ?? 8;
    if (input.audio) {
      audioFile = path.join(dir, "voice.m4a");
      await fs.writeFile(audioFile, input.audio);
      duration = Math.max(duration, ((await probeDuration(audioFile)) ?? duration) + 0.7);
    }
    duration = Math.min(60, Math.round(duration * 100) / 100);
    const speech = Math.max(1, duration - 0.7);
    const ass = path.join(dir, "subs.ass");
    await fs.writeFile(ass, buildAss(buildCues(input.text, speech), { tag: input.tag, duration, cta: input.cta, price: input.productImage ? input.price : null }));

    // 1) frem+tilbage-loop i fuld opløsning (glat og uden hop)
    const pingpong = path.join(dir, "pingpong.mp4");
    await run([
      "-i", clip,
      "-filter_complex",
      "[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,fps=30,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]",
      "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-y", pingpong,
    ]);

    // 2) loop til fuld længde + undertekster + lyd → endelig H.264/AAC
    const out = path.join(dir, "final.mp4");
    const fonts = fontsDir().replace(/\\/g, "/").replace(/:/g, "\\:");
    const assArg = ass.replace(/\\/g, "/").replace(/:/g, "\\:");
    const args = ["-stream_loop", "-1", "-i", pingpong];
    if (audioFile) args.push("-i", audioFile);
    else args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
    // Produktkort: hvidt kort med produktbilledet, glider ind efter 1,2 s
    let video = "[0:v]";
    let pre = "";
    if (input.productImage) {
      const img = path.join(dir, "product.jpg");
      await fs.writeFile(img, input.productImage);
      args.push("-loop", "1", "-i", img);
      pre =
        "[2:v]scale=300:300:force_original_aspect_ratio=decrease,pad=330:330:(ow-iw)/2:(oh-ih)/2:white,setsar=1,format=yuv420p[card];" +
        "[0:v][card]overlay=x=W-w-30:y=120:enable='gte(t,1.2)':shortest=1[o];";
      video = "[o]";
    }
    args.push(
      "-filter_complex", `${pre}${video}ass=${assArg}:fontsdir=${fonts}[v];[1:a]apad[a]`,
      "-map", "[v]", "-map", "[a]", "-t", String(duration), "-r", "30",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1",
      "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart", "-y", out,
    );
    await run(args);
    return { bytes: new Uint8Array(await fs.readFile(out)), duration };
  });
}

/**
 * Gratis klip uden GPU: influencerens billede med langsom zoom (Ken Burns).
 * Bruges når Hugging Face-kvoten er brugt, så der altid kommer en video ud.
 */
export async function stillClip(image: Uint8Array, seconds = 5): Promise<Uint8Array> {
  return withTmp(async (dir) => {
    const img = path.join(dir, "still.jpg");
    const out = path.join(dir, "still.mp4");
    await fs.writeFile(img, image);
    const frames = Math.round(seconds * 30);
    await run([
      "-framerate", "30", "-loop", "1", "-i", img, "-frames:v", String(frames),
      "-vf",
      "scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560," +
        `zoompan=z='1+0.12*on/${frames}':d=1:x='iw/2-(iw/zoom/2)':y='ih/3-(ih/zoom/3)':s=720x1280:fps=30,setsar=1`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-y", out,
    ]);
    return new Uint8Array(await fs.readFile(out));
  });
}

/** Lille JPEG-thumbnail fra et videoklip (til dashboardet). */
export async function thumbnail(video: Uint8Array, atSeconds = 1): Promise<Uint8Array> {
  return withTmp(async (dir) => {
    const f = path.join(dir, "v.mp4");
    const o = path.join(dir, "t.jpg");
    await fs.writeFile(f, video);
    await run(["-ss", String(atSeconds), "-i", f, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", "-y", o], 60_000);
    return new Uint8Array(await fs.readFile(o));
  });
}

/** Konverterer et billede (webp/png/jpg) til JPEG – sikkert input til videomodellen. */
export async function toJpeg(image: Uint8Array): Promise<Uint8Array> {
  return withTmp(async (dir) => {
    const f = path.join(dir, "in.img");
    const o = path.join(dir, "out.jpg");
    await fs.writeFile(f, image);
    await run(["-i", f, "-frames:v", "1", "-q:v", "2", "-y", o], 60_000);
    return new Uint8Array(await fs.readFile(o));
  });
}
