// TikTok officielle API'er: Login Kit (OAuth v2) + Content Posting API (Direct Post) + Display API.
import { env, appUrl } from "../env";

const AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const API = "https://open.tiktokapis.com/v2";
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish", "video.upload", "video.list"];

export function redirectUri(): string {
  return `${appUrl()}/api/tiktok/callback`;
}

export function authorizeUrl(state: string, codeChallenge?: string): string {
  const p = new URLSearchParams({
    client_key: env("TIKTOK_CLIENT_KEY") ?? "",
    scope: TIKTOK_SCOPES.join(","),
    response_type: "code",
    redirect_uri: redirectUri(),
    state,
  });
  if (codeChallenge) {
    p.set("code_challenge", codeChallenge);
    p.set("code_challenge_method", "S256");
  }
  return `${AUTH_URL}?${p.toString()}`;
}

export interface TokenResponse {
  open_id: string;
  scope: string;
  access_token: string;
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
  token_type: string;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({
      client_key: env("TIKTOK_CLIENT_KEY") ?? "",
      client_secret: env("TIKTOK_CLIENT_SECRET") ?? "",
      ...body,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json.error || !json.access_token) {
    throw new Error(`TikTok token-fejl: ${json.error_description ?? json.error ?? res.status}`);
  }
  return json;
}

export function exchangeCode(code: string, codeVerifier?: string) {
  return tokenRequest({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri(),
    ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
  });
}

export function refreshToken(refresh: string) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
}

export async function revokeToken(token: string) {
  await fetch(`${API}/oauth/revoke/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: env("TIKTOK_CLIENT_KEY") ?? "", client_secret: env("TIKTOK_CLIENT_SECRET") ?? "", token }),
  }).catch(() => undefined);
}

async function apiCall(path: string, accessToken: string, body?: unknown, query = ""): Promise<any> {
  const res = await fetch(`${API}${path}${query}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json: any = await res.json().catch(() => ({}));
  const code = json?.error?.code;
  if (!res.ok || (code && code !== "ok")) {
    const err = new Error(`TikTok ${path}: ${code ?? res.status} – ${json?.error?.message ?? ""}`.trim());
    (err as any).code = code;
    (err as any).status = res.status;
    throw err;
  }
  return json.data;
}

export async function getUserInfo(accessToken: string) {
  const res = await fetch(`${API}/user/info/?fields=open_id,display_name,avatar_url`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });
  const json: any = await res.json().catch(() => ({}));
  return json?.data?.user ?? null;
}

export interface CreatorInfo {
  creator_avatar_url?: string;
  creator_username?: string;
  creator_nickname?: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec: number;
}

export function queryCreatorInfo(accessToken: string): Promise<CreatorInfo> {
  return apiCall("/post/publish/creator_info/query/", accessToken, {});
}

export interface PostInfo {
  title: string;
  privacy_level: string;
  disable_duet: boolean;
  disable_comment: boolean;
  disable_stitch: boolean;
  video_cover_timestamp_ms?: number;
  brand_content_toggle: boolean;
  brand_organic_toggle: boolean;
  is_aigc: boolean;
}

export const MIN_CHUNK = 5 * 1024 * 1024;
export const MAX_CHUNK = 64 * 1024 * 1024;

/** TikTok chunk-regler: <64MB → én chunk; ellers chunks på 10MB, sidste chunk absorberer resten. */
export function chunkPlan(size: number, preferred = 10 * 1024 * 1024) {
  if (size <= MAX_CHUNK) return { chunk_size: size, total_chunk_count: 1 };
  const chunk = Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, preferred));
  return { chunk_size: chunk, total_chunk_count: Math.floor(size / chunk) };
}

export function initDirectPostFileUpload(accessToken: string, post: PostInfo, videoSize: number) {
  const plan = chunkPlan(videoSize);
  return apiCall("/post/publish/video/init/", accessToken, {
    post_info: post,
    source_info: { source: "FILE_UPLOAD", video_size: videoSize, ...plan },
  }) as Promise<{ publish_id: string; upload_url: string }>;
}

export function initDirectPostPullUrl(accessToken: string, post: PostInfo, videoUrl: string) {
  return apiCall("/post/publish/video/init/", accessToken, {
    post_info: post,
    source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
  }) as Promise<{ publish_id: string }>;
}

export async function uploadVideo(uploadUrl: string, data: Uint8Array) {
  const { chunk_size, total_chunk_count } = chunkPlan(data.byteLength);
  for (let i = 0; i < total_chunk_count; i++) {
    const start = i * chunk_size;
    const end = i === total_chunk_count - 1 ? data.byteLength : start + chunk_size;
    const part = data.slice(start, end);
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(part.byteLength),
        "Content-Range": `bytes ${start}-${end - 1}/${data.byteLength}`,
      },
      body: part as any,
      signal: AbortSignal.timeout(120_000),
    });
    if (!(res.status === 201 || res.status === 206 || res.ok)) throw new Error(`TikTok upload fejlede (chunk ${i + 1}): ${res.status}`);
  }
}

export function fetchPostStatus(accessToken: string, publishId: string) {
  return apiCall("/post/publish/status/fetch/", accessToken, { publish_id: publishId }) as Promise<{
    status: "PROCESSING_UPLOAD" | "PROCESSING_DOWNLOAD" | "SEND_TO_USER_INBOX" | "PUBLISH_COMPLETE" | "FAILED";
    fail_reason?: string;
    publicaly_available_post_id?: (string | number)[];
    uploaded_bytes?: number;
  }>;
}

export function queryVideos(accessToken: string, videoIds: string[]) {
  return apiCall(
    "/video/query/",
    accessToken,
    { filters: { video_ids: videoIds.slice(0, 20) } },
    "?fields=id,title,share_url,view_count,like_count,comment_count,share_count,create_time",
  ) as Promise<{ videos: any[] }>;
}
