import { query, one } from "../db";
import { decrypt, encrypt } from "../crypto";
import { refreshToken, TokenResponse } from "./api";

export async function saveAccount(tok: TokenResponse, user: any) {
  const now = Date.now();
  await query(
    `INSERT INTO tiktok_accounts (open_id, display_name, avatar_url, scopes, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, is_active, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,now())
     ON CONFLICT (open_id) DO UPDATE SET display_name=EXCLUDED.display_name, avatar_url=EXCLUDED.avatar_url, scopes=EXCLUDED.scopes,
       access_token_enc=EXCLUDED.access_token_enc, refresh_token_enc=EXCLUDED.refresh_token_enc,
       access_expires_at=EXCLUDED.access_expires_at, refresh_expires_at=EXCLUDED.refresh_expires_at, is_active=true, updated_at=now()`,
    [
      tok.open_id,
      user?.display_name ?? null,
      user?.avatar_url ?? null,
      tok.scope,
      encrypt(tok.access_token),
      encrypt(tok.refresh_token),
      new Date(now + tok.expires_in * 1000).toISOString(),
      new Date(now + tok.refresh_expires_in * 1000).toISOString(),
    ],
  );
}

export async function activeAccount() {
  return one<any>("SELECT * FROM tiktok_accounts WHERE is_active ORDER BY updated_at DESC LIMIT 1");
}

/** Returnerer et gyldigt access token, fornyer automatisk når det er tæt på udløb. */
export async function getAccessToken(account: any): Promise<string> {
  if (new Date(account.access_expires_at).getTime() - Date.now() > 5 * 60_000) return decrypt(account.access_token_enc);
  if (new Date(account.refresh_expires_at).getTime() < Date.now()) {
    await query("UPDATE tiktok_accounts SET is_active=false WHERE id=$1", [account.id]);
    throw new Error("TikTok refresh token er udløbet – forbind kontoen igen");
  }
  const tok = await refreshToken(decrypt(account.refresh_token_enc));
  await query(
    `UPDATE tiktok_accounts SET access_token_enc=$2, refresh_token_enc=$3, access_expires_at=$4, refresh_expires_at=$5, updated_at=now() WHERE id=$1`,
    [
      account.id,
      encrypt(tok.access_token),
      encrypt(tok.refresh_token),
      new Date(Date.now() + tok.expires_in * 1000).toISOString(),
      new Date(Date.now() + tok.refresh_expires_in * 1000).toISOString(),
    ],
  );
  return tok.access_token;
}
