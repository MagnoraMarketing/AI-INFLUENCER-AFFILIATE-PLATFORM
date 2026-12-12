"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { query, one } from "@/lib/db";
import { getSetting, setSetting, SettingKey, DEFAULT_SETTINGS } from "@/lib/settings";
import { enqueue, retryJob, cancelJob } from "@/lib/jobs/engine";
import { runJobs } from "@/lib/jobs/runner";
import { scheduleTask } from "@/lib/jobs/schedule";
import { log, errMsg } from "@/lib/logger";
import { checkHf } from "@/lib/hf/service";
import { whoami } from "@/lib/hf/gradio";
import { saveMedia } from "@/lib/media/store";
import { toJpeg } from "@/lib/video/ffmpeg";
import { createProjectForProduct } from "@/lib/pipeline/content";
import { createSalesVideo } from "@/lib/pipeline/quick";
import { approvePublishingJob } from "@/lib/pipeline/publish";
import { importSalesCsv } from "@/lib/pipeline/partnerads";
import { cleanAffiliateLink, deeplinkTemplateFrom, partnerIdFrom } from "@/lib/partnerads/links";
import { addReferenceImage, generateReferenceImage, getActiveProfile, setPrimaryReference } from "@/lib/pipeline/influencer";
import { revokeToken } from "@/lib/tiktok/api";
import { decrypt, encrypt } from "@/lib/crypto";

const bool = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true";
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function done(path: string, msg?: string) {
  revalidatePath(path);
  redirect(msg ? `${path}?msg=${encodeURIComponent(msg)}` : path);
}

// ---------- System ----------
export async function toggleEmergencyStop(formData: FormData) {
  await requireAdmin();
  const on = bool(formData, "on");
  await setSetting("emergency_stop", on);
  await log(on ? "warn" : "info", "system", on ? "NØDSTOP AKTIVERET" : "Nødstop deaktiveret");
  done(str(formData, "back") || "/", on ? "Nødstop aktiveret" : "Nødstop deaktiveret");
}

export async function runCronTask(formData: FormData) {
  await requireAdmin();
  const task = str(formData, "task");
  let msg = "";
  try {
    const r = await scheduleTask(task);
    msg = `${task}: ${r.processed.length} jobs behandlet`;
  } catch (e) {
    msg = `Fejl: ${errMsg(e)}`;
  }
  done(str(formData, "back") || "/system", msg);
}

export async function runPendingJobs(formData: FormData) {
  await requireAdmin();
  const r = await runJobs({ budgetMs: 45_000 });
  done(str(formData, "back") || "/system", `${r.processed.length} jobs behandlet`);
}

export async function retryJobAction(formData: FormData) {
  await requireAdmin();
  await retryJob(Number(formData.get("id")));
  done("/system", "Job sat i kø igen");
}

export async function cancelJobAction(formData: FormData) {
  await requireAdmin();
  await cancelJob(Number(formData.get("id")));
  done("/system", "Job annulleret");
}

const EDITABLE: SettingKey[] = [
  "auto_video",
  "voice",
  "clip_seconds",
  "hf_max_runs_per_day",
  "hf_video_space",
  "hf_tts_space",
  "hf_image_space",
  "tiktok_app_audited",
  "tiktok_default_privacy",
  "tiktok_require_manual_approval",
  "partnerads_partner_id",
  "partnerads_subid_param",
  "partnerads_report_url",
  "videos_per_day",
  "default_commission_percent",
];

export async function saveSettings(formData: FormData) {
  await requireAdmin();
  const keys = String(formData.get("_keys") ?? "").split(",").filter(Boolean) as SettingKey[];
  for (const k of keys) {
    if (!EDITABLE.includes(k)) continue;
    const def = DEFAULT_SETTINGS[k];
    let v: any;
    if (typeof def === "boolean") v = bool(formData, k);
    else if (typeof def === "number") {
      v = Number(formData.get(k));
      if (!isFinite(v) || v < 0) continue;
      if (k === "hf_max_runs_per_day") v = Math.min(20, Math.max(1, Math.floor(v)));
      if (k === "clip_seconds") v = Math.min(5, Math.max(2, v));
      if (k === "videos_per_day") v = Math.min(4, Math.max(1, Math.floor(v)));
    } else {
      v = str(formData, k);
      if (k === "voice" && !["kvinde", "mand"].includes(v)) continue;
      if (k === "partnerads_partner_id" && v) {
        const id = partnerIdFrom(v); // accepterer både "52168" og et indsat affiliate-link
        if (!id) continue;
        v = id;
      }
      if (k.startsWith("hf_") && k.endsWith("_space")) {
        try {
          const u = new URL(v);
          if (u.protocol !== "https:" || !u.hostname.endsWith(".hf.space")) continue;
          v = u.origin;
        } catch {
          continue;
        }
      }
    }
    await setSetting(k, v);
  }
  await log("info", "settings", `Indstillinger opdateret: ${keys.join(", ")}`);
  done(str(formData, "back") || "/system", "Gemt");
}

// ---------- Hugging Face (gratis AI) ----------
export async function saveHfToken(formData: FormData) {
  await requireAdmin();
  const token = str(formData, "token");
  if (!/^hf_[A-Za-z0-9]{20,}$/.test(token)) done("/ai", "Det ligner ikke et Hugging Face-token (starter med hf_)");
  let msg = "";
  try {
    const acc = await whoami(token);
    await setSetting("hf_token_enc", encrypt(token));
    await setSetting("hf_quota_wait_until", null);
    await log("info", "huggingface", `Hugging Face forbundet (${acc.name})`);
    msg = acc.canPay
      ? `Forbundet som ${acc.name} – men kontoen har en betalingsmetode, så generering er spærret for at sikre 0 kr.`
      : `Forbundet som ${acc.name} – gratis konto ✓`;
  } catch (e) {
    msg = `Kunne ikke forbinde: ${errMsg(e)}`;
  }
  done("/ai", msg);
}

export async function removeHfToken() {
  await requireAdmin();
  await setSetting("hf_token_enc", null);
  await log("info", "huggingface", "Hugging Face-token fjernet");
  done("/ai", "Hugging Face afbrudt");
}

export async function runHfCheck() {
  await requireAdmin();
  const st = await checkHf();
  done("/ai", `${st.label}${st.reasons.length ? ": " + st.reasons.join(" ") : ""}`);
}

export async function makeReferenceImage() {
  await requireAdmin();
  let msg = "Nyt billede lavet gratis og valgt som hovedbillede";
  try {
    await generateReferenceImage();
  } catch (e) {
    msg = `Kunne ikke lave billede: ${errMsg(e)}`;
  }
  done("/ai", msg);
}

export async function uploadReferenceImage(formData: FormData) {
  await requireAdmin();
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) done("/ai", "Vælg et billede");
  if (file!.size > 8 * 1024 * 1024) done("/ai", "Billedet er for stort (maks 8 MB)");
  let msg = "Billede uploadet og valgt som hovedbillede";
  try {
    const jpg = await toJpeg(new Uint8Array(await file!.arrayBuffer()));
    const media = await saveMedia(jpg, { kind: "reference", mime: "image/jpeg" });
    const p = await getActiveProfile();
    await addReferenceImage(p.id, media.url, "Uploadet", true, media.id);
  } catch (e) {
    msg = `Upload fejlede: ${errMsg(e)}`;
  }
  done(str(formData, "back") || "/ai", msg);
}

export async function choosePrimaryReference(formData: FormData) {
  await requireAdmin();
  await setPrimaryReference(Number(formData.get("id")));
  done(str(formData, "back") || "/ai", "Hovedbillede valgt");
}

/** Laver en komplet testvideo nu (manuskript → stemme → AI-klip → samling) for det bedste produkt. */
export async function makeTestVideo(formData: FormData) {
  await requireAdmin();
  let msg = "";
  let id = 0;
  try {
    const pid = Number(formData.get("product_id")) || (await one<any>(
      `SELECT p.id FROM products p JOIN affiliate_programs ap ON ap.id=p.program_id AND ap.is_approved AND ap.is_active
       WHERE NOT p.is_excluded AND p.in_stock IS NOT FALSE ORDER BY p.score DESC NULLS LAST LIMIT 1`,
    ))?.id;
    if (!pid) throw new Error("Ingen produkter endnu – importér fra Partner-Ads først");
    id = await createProjectForProduct(Number(pid));
    const r = await runJobs({ types: ["content.script", "content.voice", "video.generate", "video.compose"], budgetMs: 285_000, maxJobs: 6 });
    const vp = await one<any>("SELECT status, stage, error FROM video_projects WHERE id=$1", [id]);
    msg = vp?.stage === "READY"
      ? "Testvideo færdig – se den i Video Library"
      : `Status: ${vp?.status ?? "?"} (${vp?.stage ?? ""}) ${vp?.error ?? ""} – ${r.processed.map((p) => `${p.type}=${p.outcome}`).join(", ")}`;
  } catch (e) {
    msg = `Fejl: ${errMsg(e)}`;
  }
  done("/ai", msg);
}

// ---------- Influencer ----------
export async function saveProfile(formData: FormData) {
  await requireAdmin();
  const p = await getActiveProfile();
  await query(
    `UPDATE influencer_profiles SET name=$2, age=$3, face_description=$4, hair_description=$5, visual_identity=$6, style_description=$7,
       personality=$8, communication_style=$9, disclosure_text=$10, updated_at=now() WHERE id=$1`,
    [
      p.id,
      str(formData, "name"),
      Math.min(30, Math.max(25, Number(formData.get("age")) || 27)),
      str(formData, "face_description"),
      str(formData, "hair_description"),
      str(formData, "visual_identity"),
      str(formData, "style_description"),
      str(formData, "personality"),
      str(formData, "communication_style"),
      str(formData, "disclosure_text"),
    ],
  );
  done("/influencer", "Profil gemt");
}

export async function addReference(formData: FormData) {
  await requireAdmin();
  const url = str(formData, "url");
  if (!/^https:\/\//.test(url)) done("/influencer", "URL skal være https");
  const p = await getActiveProfile();
  await addReferenceImage(p.id, url, str(formData, "description") || null, bool(formData, "primary"), null);
  done("/influencer", "Referencebillede tilføjet");
}

export async function deleteAsset(formData: FormData) {
  await requireAdmin();
  await query("DELETE FROM influencer_assets WHERE id=$1", [Number(formData.get("id"))]);
  done("/influencer");
}

// ---------- Produkter / Partner-Ads ----------
export async function createProject(formData: FormData) {
  await requireAdmin();
  let id = 0;
  try {
    id = await createProjectForProduct(Number(formData.get("product_id")));
    await runJobs({ types: ["content.script", "content.voice"], budgetMs: 30_000, maxJobs: 4 });
  } catch (e) {
    done("/products", errMsg(e));
  }
  redirect(`/studio?project=${id}`);
}

/** Én knap: kampagne (+ evt. produktlink) → manuskript, voiceover og video med Kelly. */
export async function makeSalesVideo(formData: FormData) {
  await requireAdmin();
  let id = 0;
  let msg = "";
  try {
    const r = await createSalesVideo(Number(formData.get("program_id")), str(formData, "link"));
    id = r.projectId;
    const run = await runJobs({ types: ["content.script", "content.voice", "video.generate", "video.compose"], budgetMs: 270_000, maxJobs: 6 });
    const last = run.processed.at(-1)?.outcome;
    msg = `Salgsvideo startet for ${r.productName}${last ? ` (${last})` : ""}`;
  } catch (e) {
    done("/studio", errMsg(e));
  }
  revalidatePath("/studio");
  redirect(`/studio?project=${id}&msg=${encodeURIComponent(msg)}`);
}

/** Gem/nulstil produktets eget affiliate-link. Et Partner-Ads-link lærer også kampagnen banner-ID'et. */
export async function saveProductLink(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  const back = str(formData, "back") || "/products";
  if (formData.get("reset")) {
    await query("UPDATE products SET manual_affiliate_url=NULL, updated_at=now() WHERE id=$1", [id]);
    done(back, "Linket er nulstillet til det automatiske");
  }
  const link = cleanAffiliateLink(str(formData, "link"));
  if (!link) done(back, "Linket kunne ikke læses – indsæt en fuld https-adresse");
  const p = await one<any>("SELECT p.id, p.program_id, ap.deeplink_template FROM products p LEFT JOIN affiliate_programs ap ON ap.id=p.program_id WHERE p.id=$1", [id]);
  if (!p) done(back, "Produktet findes ikke");
  const auto = p.deeplink_template ? null : deeplinkTemplateFrom(link!);
  if (auto) await query("UPDATE affiliate_programs SET deeplink_template=$2 WHERE id=$1 AND deeplink_template IS NULL", [p.program_id, auto]);
  await query("UPDATE products SET manual_affiliate_url=$2, updated_at=now() WHERE id=$1", [id, link]);
  done(back, auto ? "Link gemt – kampagnens affiliate-link er også lært" : "Link gemt");
}

export async function toggleExclude(formData: FormData) {
  await requireAdmin();
  await query("UPDATE products SET is_excluded = NOT is_excluded WHERE id=$1", [Number(formData.get("id"))]);
  done(str(formData, "back") || "/products");
}

export async function saveProgram(formData: FormData) {
  await requireAdmin();
  const feed = str(formData, "feed_url");
  let deeplink = str(formData, "deeplink_template").replace(/PRODUKTLINK/g, "{url}");
  if (feed && !/^https:\/\//.test(feed)) done("/partner-ads", "Feed-URL skal være https");
  // Et indsat affiliate-link (fx klikbanner.php?partnerid=…&bannerid=…) laves selv om til en skabelon.
  if (deeplink && !deeplink.includes("{url}")) {
    const t = deeplinkTemplateFrom(deeplink);
    if (!t) done("/partner-ads", "Kunne ikke læse affiliate-linket – indsæt et link fra Partner-Ads med partnerid og bannerid");
    deeplink = t!;
  }
  if (deeplink && !/^https:\/\//.test(deeplink)) done("/partner-ads", "Affiliate-link skal være https");
  await query(
    `UPDATE affiliate_programs SET feed_url=NULLIF($2,''), deeplink_template=NULLIF($3,''), is_active=$4 WHERE id=$1`,
    [Number(formData.get("id")), feed, deeplink, bool(formData, "is_active")],
  );
  // Partner-ID'et læres automatisk fra linket første gang.
  const learned = partnerIdFrom(deeplink.replace("{url}", "")) ?? partnerIdFrom(feed);
  let note = "";
  if (learned) {
    const current = await getSetting("partnerads_partner_id");
    if (!current) {
      await setSetting("partnerads_partner_id", learned);
      note = ` – Partner-ID ${learned} gemt`;
    } else if (current !== learned) {
      note = ` – OBS: linket har Partner-ID ${learned}, men indstillingen er ${current}`;
    }
  }
  done("/partner-ads", `Program gemt${note}`);
}

export async function importProgramFeed(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  await enqueue("partnerads.import_feed", { programId: id }, { idempotencyKey: `import_feed:${id}:${Date.now()}` });
  const r = await runJobs({ types: ["partnerads.import_feed"], budgetMs: 55_000, maxJobs: 1 });
  await enqueue("products.rank", {}, { idempotencyKey: `rank:${Date.now()}` });
  await runJobs({ types: ["products.rank"], budgetMs: 20_000, maxJobs: 1 });
  const p = await one<any>("SELECT last_import_status, last_import_count FROM affiliate_programs WHERE id=$1", [id]);
  done("/partner-ads", `${r.processed[0]?.outcome ?? "?"}: ${p?.last_import_status ?? ""} (${p?.last_import_count ?? 0} produkter)`);
}

export async function uploadSalesCsv(formData: FormData) {
  await requireAdmin();
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) done("/revenue", "Vælg en CSV-fil");
  if (file!.size > 5 * 1024 * 1024) done("/revenue", "Filen er for stor (maks 5 MB)");
  const buf = new Uint8Array(await file!.arrayBuffer());
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("�")) text = new TextDecoder("latin1").decode(buf);
  const r = await importSalesCsv(text);
  done("/revenue", `${r.stored} af ${r.parsed} salg importeret (rækker uden ordre-ID eller provision afvises)`);
}

// ---------- Video / publicering ----------
export async function regenerateScript(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("project_id"));
  await enqueue("content.script", { projectId: id }, { idempotencyKey: `script:${id}:${Date.now()}`, videoProjectId: id });
  await runJobs({ types: ["content.script"], budgetMs: 20_000, maxJobs: 1 });
  done(`/studio`, "Nyt manuskript genereret");
}

export async function requestGeneration(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("project_id"));
  await query(
    `UPDATE jobs SET status='PENDING', run_at=now(), error=NULL, finished_at=NULL
     WHERE type IN ('content.voice','video.generate','video.compose') AND video_project_id=$1 AND status IN ('WAITING_FOR_FREE_GENERATION','BLOCKED','FAILED')`,
    [id],
  );
  const hasVoice = await one<any>("SELECT 1 FROM video_assets WHERE video_project_id=$1 AND kind='audio'", [id]);
  const key = `manual:${id}:${new Date().toISOString().slice(0, 13)}`;
  if (!hasVoice) await enqueue("content.voice", { projectId: id }, { idempotencyKey: `voice-${key}`, videoProjectId: id, maxAttempts: 2 });
  else await enqueue("video.generate", { projectId: id }, { idempotencyKey: `gen-${key}`, videoProjectId: id, maxAttempts: 2 });
  const r = await runJobs({ types: ["content.voice", "video.generate", "video.compose"], budgetMs: 285_000, maxJobs: 4 });
  done("/studio", r.processed.map((p) => p.outcome).join(", ") || "Intet at køre");
}

export async function approvePublish(formData: FormData) {
  await requireAdmin();
  if (!bool(formData, "consent")) done("/calendar", "Du skal bekræfte at du har set videoen og accepterer TikToks Music Usage Confirmation");
  await approvePublishingJob(Number(formData.get("id")), {
    privacy_level: str(formData, "privacy_level") || "SELF_ONLY",
    title: str(formData, "title"),
    disable_comment: bool(formData, "disable_comment"),
    disable_duet: bool(formData, "disable_duet"),
    disable_stitch: bool(formData, "disable_stitch"),
    brand_content_toggle: bool(formData, "brand_content_toggle"),
    brand_organic_toggle: bool(formData, "brand_organic_toggle"),
    scheduled_at: str(formData, "scheduled_at") ? new Date(str(formData, "scheduled_at")).toISOString() : null,
  });
  await log("info", "tiktok", `Opslag ${formData.get("id")} godkendt til publicering`);
  done("/calendar", "Godkendt – publiceres på det planlagte tidspunkt");
}

export async function rejectPublish(formData: FormData) {
  await requireAdmin();
  await query(`UPDATE publishing_jobs SET status='BLOCKED', error='Afvist manuelt' WHERE id=$1 AND status IN ('WAITING_FOR_APPROVAL','PENDING')`, [Number(formData.get("id"))]);
  done("/calendar", "Afvist");
}

export async function disconnectTikTok(formData: FormData) {
  await requireAdmin();
  const acc = await one<any>("SELECT * FROM tiktok_accounts WHERE id=$1", [Number(formData.get("id"))]);
  if (acc) {
    try {
      await revokeToken(decrypt(acc.access_token_enc));
    } catch {}
    await query("UPDATE tiktok_accounts SET is_active=false WHERE id=$1", [acc.id]);
  }
  done("/tiktok", "Konto afbrudt");
}

export async function saveSchedule(formData: FormData) {
  await requireAdmin();
  const slots = str(formData, "slots").split(/[,\s]+/).filter((s) => /^\d{2}:\d{2}$/.test(s)).slice(0, 4);
  if (!slots.length) done("/calendar", "Angiv tider som HH:MM");
  await query("UPDATE publishing_schedule SET is_active=false");
  for (const s of slots) {
    await query(`INSERT INTO publishing_schedule (slot_time, is_active) VALUES ($1,true) ON CONFLICT (slot_time) DO UPDATE SET is_active=true`, [s]);
  }
  done("/calendar", "Plan gemt");
}
