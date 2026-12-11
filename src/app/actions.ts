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
import { checkFreeAccess, refreshPrices } from "@/lib/fal/protection";
import { createProjectForProduct } from "@/lib/pipeline/content";
import { approvePublishingJob } from "@/lib/pipeline/publish";
import { importSalesCsv } from "@/lib/pipeline/partnerads";
import { addReferenceImage, getActiveProfile } from "@/lib/pipeline/influencer";
import { revokeToken } from "@/lib/tiktok/api";
import { decrypt } from "@/lib/crypto";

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
  "fal_generation_enabled",
  "fal_video_endpoint",
  "fal_compose_endpoint",
  "fal_auto_topup_disabled_confirmed",
  "fal_max_generations_per_day",
  "tts_enabled",
  "tts_voice_id",
  "tts_model_id",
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
      if (k === "fal_max_generations_per_day") v = Math.min(10, Math.floor(v));
      if (k === "videos_per_day") v = Math.min(4, Math.max(1, Math.floor(v)));
    } else v = str(formData, k);
    await setSetting(k, v);
  }
  await log("info", "settings", `Indstillinger opdateret: ${keys.join(", ")}`);
  done(str(formData, "back") || "/system", "Gemt");
}

// ---------- fal.ai ----------
export async function refreshFalPrices(formData: FormData) {
  await requireAdmin();
  const r = await refreshPrices();
  done(str(formData, "back") || "/fal", r.errors.length ? `Fejl: ${r.errors.join("; ")}` : `${r.updated} priser opdateret`);
}

export async function runFreeAccessCheck(formData: FormData) {
  await requireAdmin();
  const ep = (await getSetting("fal_video_endpoint")) as string;
  const d = await checkFreeAccess(ep);
  done(str(formData, "back") || "/protection", `${d.label}`);
}

export async function toggleEndpoint(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "endpoint_id");
  const enable = bool(formData, "enable");
  await query("UPDATE fal_endpoints SET is_enabled=$2 WHERE endpoint_id=$1", [id, enable]);
  await log("info", "fal", `Endpoint ${id} ${enable ? "aktiveret" : "deaktiveret"}`);
  done("/fal");
}

export async function updateEndpointUnits(formData: FormData) {
  await requireAdmin();
  const units = Number(formData.get("expected_units"));
  if (!(units > 0)) done("/fal", "Ugyldigt antal enheder");
  await query("UPDATE fal_endpoints SET expected_units=$2 WHERE endpoint_id=$1", [str(formData, "endpoint_id"), units]);
  done("/fal", "Gemt");
}

export async function addEndpoint(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "endpoint_id");
  if (!/^[a-z0-9-]+\/[a-z0-9._/-]+$/i.test(id)) done("/fal", "Ugyldigt endpoint-id");
  await query(
    `INSERT INTO fal_endpoints (endpoint_id, purpose, label, expected_units) VALUES ($1,$2,$3,$4) ON CONFLICT (endpoint_id) DO NOTHING`,
    [id, str(formData, "purpose") || "image-to-video", str(formData, "label") || id, Number(formData.get("expected_units")) || 5],
  );
  done("/fal", "Endpoint tilføjet (deaktiveret, pris ukendt indtil pristjek)");
}

export async function saveAttestation(formData: FormData) {
  await requireAdmin();
  const amount = Number(formData.get("amount_usd"));
  if (!(amount > 0)) done("/protection", "Beløb skal være > 0");
  if (!bool(formData, "confirm")) done("/protection", "Du skal bekræfte erklæringen");
  const expires = str(formData, "expires_at");
  await setSetting("fal_free_credit_attestation", {
    amount_usd: amount,
    expires_at: expires ? new Date(expires).toISOString() : null,
    note: str(formData, "note").slice(0, 300),
    attested_at: new Date().toISOString(),
  });
  await log("warn", "free-usage-guard", `Gratis credits registreret manuelt: ${amount} USD`, { expires });
  done("/protection", "Registrering gemt");
}

export async function clearAttestation() {
  await requireAdmin();
  await setSetting("fal_free_credit_attestation", null);
  await log("info", "free-usage-guard", "Registrering af gratis credits fjernet");
  done("/protection", "Registrering fjernet");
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
  await addReferenceImage(p.id, url, str(formData, "description") || null, bool(formData, "primary"));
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

export async function toggleExclude(formData: FormData) {
  await requireAdmin();
  await query("UPDATE products SET is_excluded = NOT is_excluded WHERE id=$1", [Number(formData.get("id"))]);
  done(str(formData, "back") || "/products");
}

export async function saveProgram(formData: FormData) {
  await requireAdmin();
  const feed = str(formData, "feed_url");
  const deeplink = str(formData, "deeplink_template");
  if (feed && !/^https:\/\//.test(feed)) done("/partner-ads", "Feed-URL skal være https");
  if (deeplink && (!/^https:\/\//.test(deeplink) || !deeplink.includes("{url}"))) done("/partner-ads", "Deeplink-skabelon skal være https og indeholde {url}");
  await query(
    `UPDATE affiliate_programs SET feed_url=NULLIF($2,''), deeplink_template=NULLIF($3,''), is_active=$4 WHERE id=$1`,
    [Number(formData.get("id")), feed, deeplink, bool(formData, "is_active")],
  );
  done("/partner-ads", "Program gemt");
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
     WHERE type='video.generate' AND video_project_id=$1 AND status IN ('WAITING_FOR_FREE_GENERATION','BLOCKED')`,
    [id],
  );
  await enqueue("video.generate", { projectId: id }, { idempotencyKey: `gen-manual:${id}:${new Date().toISOString().slice(0, 13)}`, videoProjectId: id, maxAttempts: 1 });
  const r = await runJobs({ types: ["video.generate"], budgetMs: 30_000, maxJobs: 2 });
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
