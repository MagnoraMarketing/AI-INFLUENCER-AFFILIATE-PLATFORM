-- AI Influencer Affiliate Platform – initial schema (PostgreSQL / Neon)
-- Idempotent: kan køres flere gange.

DO $$ BEGIN
  CREATE TYPE job_status AS ENUM (
    'PENDING','PROCESSING','COMPLETED','FAILED',
    'WAITING_FOR_FREE_GENERATION','BLOCKED','WAITING_FOR_APPROVAL'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id bigserial PRIMARY KEY,
  email text UNIQUE,
  display_name text,
  role text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS influencer_profiles (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  age int NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  face_description text NOT NULL,
  hair_description text NOT NULL,
  visual_identity text NOT NULL,
  style_description text NOT NULL,
  voice_profile jsonb NOT NULL DEFAULT '{}',
  personality text NOT NULL,
  communication_style text NOT NULL,
  disclosure_text text NOT NULL,
  seed int,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS influencer_assets (
  id bigserial PRIMARY KEY,
  profile_id bigint NOT NULL REFERENCES influencer_profiles(id) ON DELETE CASCADE,
  kind text NOT NULL, -- reference_image | voice_sample | other
  url text NOT NULL,
  storage_key text,
  description text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS affiliate_programs (
  id bigserial PRIMARY KEY,
  network text NOT NULL DEFAULT 'partner-ads',
  external_program_id text,
  merchant text NOT NULL,
  feed_url text,
  deeplink_template text, -- fx https://www.partner-ads.com/dk/klikbanner.php?partnerid=X&bannerid=Y&htmlurl={url}
  category text,
  program_url text,
  status text,
  click_rate numeric(12,4),
  lead_rate numeric(12,4),
  commission_type text NOT NULL DEFAULT 'percent', -- percent | fixed
  commission_value numeric(12,4),                  -- reel sats hvis kendt
  commission_is_estimate boolean NOT NULL DEFAULT true,
  cookie_days int,
  is_active boolean NOT NULL DEFAULT true,
  last_import_at timestamptz,
  last_import_status text,
  last_import_count int,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (network, merchant)
);

CREATE TABLE IF NOT EXISTS products (
  id bigserial PRIMARY KEY,
  program_id bigint REFERENCES affiliate_programs(id) ON DELETE SET NULL,
  external_id text NOT NULL,
  merchant text NOT NULL,
  name text NOT NULL,
  description text,
  price numeric(12,2),
  old_price numeric(12,2),
  currency text NOT NULL DEFAULT 'DKK',
  image_url text,
  category text,
  brand text,
  ean text,
  in_stock boolean,
  stock_quantity int,
  affiliate_url text,
  product_url text,
  raw jsonb,
  -- Product intelligence
  score numeric(12,4),
  expected_earnings numeric(12,2),
  score_breakdown jsonb,
  ranked_at timestamptz,
  is_excluded boolean NOT NULL DEFAULT false,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant, external_id)
);
CREATE INDEX IF NOT EXISTS products_score_idx ON products (score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS products_category_idx ON products (category);

CREATE TABLE IF NOT EXISTS affiliate_links (
  id bigserial PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  video_project_id bigint,
  code text NOT NULL UNIQUE,
  sub_id text NOT NULL,
  target_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS video_projects (
  id bigserial PRIMARY KEY,
  product_id bigint REFERENCES products(id) ON DELETE SET NULL,
  profile_id bigint REFERENCES influencer_profiles(id) ON DELETE SET NULL,
  status job_status NOT NULL DEFAULT 'PENDING',
  stage text NOT NULL DEFAULT 'SCRIPT', -- SCRIPT | VOICE | VIDEO | COMPOSE | READY | PUBLISHED
  slot_at timestamptz,
  title text,
  hook text,
  cta text,
  caption text,
  hashtags text[],
  video_prompt text,
  affiliate_link_id bigint REFERENCES affiliate_links(id) ON DELETE SET NULL,
  production_cost_usd numeric(12,4) NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, slot_at)
);
DO $$ BEGIN
  ALTER TABLE affiliate_links ADD CONSTRAINT affiliate_links_project_fk
    FOREIGN KEY (video_project_id) REFERENCES video_projects(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS video_scripts (
  id bigserial PRIMARY KEY,
  video_project_id bigint NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  version int NOT NULL DEFAULT 1,
  hook text NOT NULL,
  hook_style text NOT NULL,
  body text NOT NULL,
  cta text NOT NULL,
  full_text text NOT NULL,
  subtitles_srt text NOT NULL,
  camera_angle text,
  presentation_style text,
  video_prompt text NOT NULL,
  generator text NOT NULL DEFAULT 'template-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_project_id, version)
);

CREATE TABLE IF NOT EXISTS fal_endpoints (
  id bigserial PRIMARY KEY,
  endpoint_id text NOT NULL UNIQUE,
  purpose text NOT NULL, -- text-to-video | image-to-video | lipsync | text-to-image | avatar | compose | audio
  label text,
  is_enabled boolean NOT NULL DEFAULT false,
  unit_price numeric(14,6),
  unit text,
  currency text,
  expected_units numeric(12,4) NOT NULL DEFAULT 1,
  price_checked_at timestamptz,
  price_status text NOT NULL DEFAULT 'UNKNOWN', -- KNOWN | UNKNOWN | ERROR
  default_input jsonb NOT NULL DEFAULT '{}',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS video_generations (
  id bigserial PRIMARY KEY,
  video_project_id bigint NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  endpoint_id text NOT NULL,
  status job_status NOT NULL DEFAULT 'PENDING',
  idempotency_key text NOT NULL UNIQUE,
  fal_request_id text UNIQUE,
  webhook_token text,
  input jsonb,
  output jsonb,
  estimated_cost_usd numeric(12,4),
  guard_decision jsonb,
  attempts int NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  finished_at timestamptz
);
-- Højst én aktiv generering pr. projekt og endpoint (beskyttelse mod dobbeltgenerering)
CREATE UNIQUE INDEX IF NOT EXISTS video_generations_one_active
  ON video_generations (video_project_id, endpoint_id)
  WHERE status IN ('PENDING','PROCESSING');

CREATE TABLE IF NOT EXISTS video_assets (
  id bigserial PRIMARY KEY,
  video_project_id bigint NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  kind text NOT NULL, -- video | audio | subtitles | thumbnail | final
  url text NOT NULL,
  storage_key text,
  mime_type text,
  size_bytes bigint,
  width int,
  height int,
  duration_s numeric(8,2),
  source text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tiktok_accounts (
  id bigserial PRIMARY KEY,
  open_id text NOT NULL UNIQUE,
  display_name text,
  avatar_url text,
  scopes text,
  access_token_enc text NOT NULL,
  refresh_token_enc text NOT NULL,
  access_expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz NOT NULL,
  creator_info jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS publishing_schedule (
  id bigserial PRIMARY KEY,
  slot_time text NOT NULL UNIQUE, -- 'HH:MM' Europe/Copenhagen
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS publishing_jobs (
  id bigserial PRIMARY KEY,
  video_project_id bigint NOT NULL UNIQUE REFERENCES video_projects(id) ON DELETE CASCADE,
  tiktok_account_id bigint REFERENCES tiktok_accounts(id) ON DELETE SET NULL,
  status job_status NOT NULL DEFAULT 'WAITING_FOR_APPROVAL',
  scheduled_at timestamptz NOT NULL,
  approved_at timestamptz,
  privacy_level text,
  title text,
  disable_comment boolean NOT NULL DEFAULT false,
  disable_duet boolean NOT NULL DEFAULT false,
  disable_stitch boolean NOT NULL DEFAULT false,
  is_aigc boolean NOT NULL DEFAULT true,
  brand_content_toggle boolean NOT NULL DEFAULT true,
  brand_organic_toggle boolean NOT NULL DEFAULT false,
  publish_id text,
  tiktok_status text,
  attempts int NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS tiktok_posts (
  id bigserial PRIMARY KEY,
  publishing_job_id bigint REFERENCES publishing_jobs(id) ON DELETE SET NULL,
  video_project_id bigint REFERENCES video_projects(id) ON DELETE SET NULL,
  tiktok_account_id bigint REFERENCES tiktok_accounts(id) ON DELETE SET NULL,
  tiktok_video_id text UNIQUE,
  publish_id text UNIQUE,
  share_url text,
  confirmed_at timestamptz,
  view_count bigint,
  like_count bigint,
  comment_count bigint,
  share_count bigint,
  profile_visits bigint,
  metrics_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS affiliate_clicks (
  id bigserial PRIMARY KEY,
  affiliate_link_id bigint NOT NULL REFERENCES affiliate_links(id) ON DELETE CASCADE,
  clicked_at timestamptz NOT NULL DEFAULT now(),
  ip_hash text,
  user_agent text,
  referer text,
  is_bot boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS affiliate_clicks_link_idx ON affiliate_clicks (affiliate_link_id);

CREATE TABLE IF NOT EXISTS affiliate_conversions (
  id bigserial PRIMARY KEY,
  external_id text NOT NULL,
  source text NOT NULL, -- partner-ads-xml | csv
  affiliate_link_id bigint REFERENCES affiliate_links(id) ON DELETE SET NULL,
  product_id bigint REFERENCES products(id) ON DELETE SET NULL,
  merchant text,
  sub_id text,
  order_value numeric(12,2),
  status text,
  converted_at timestamptz,
  raw jsonb,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE TABLE IF NOT EXISTS affiliate_commissions (
  id bigserial PRIMARY KEY,
  conversion_id bigint NOT NULL UNIQUE REFERENCES affiliate_conversions(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  currency text NOT NULL DEFAULT 'DKK',
  status text,
  is_actual boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fal_usage_logs (
  id bigserial PRIMARY KEY,
  endpoint_id text,
  video_generation_id bigint REFERENCES video_generations(id) ON DELETE SET NULL,
  action text NOT NULL, -- PRICE_CHECK | BALANCE_CHECK | GUARD_ALLOW | GUARD_BLOCK | SUBMIT | RESULT | ERROR
  allowed boolean,
  reason text,
  estimated_cost_usd numeric(12,4),
  balance_before numeric(14,4),
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fal_usage_logs_created_idx ON fal_usage_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS free_credit_snapshots (
  id bigserial PRIMARY KEY,
  source text NOT NULL, -- api | manual_attestation
  api_balance numeric(14,4),
  currency text,
  attested_free_total numeric(14,4),
  attested_free_expires_at timestamptz,
  free_spent_ledger numeric(14,4),
  free_remaining numeric(14,4),
  free_access text NOT NULL, -- YES | NO | UNKNOWN
  reason text,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_logs (
  id bigserial PRIMARY KEY,
  level text NOT NULL, -- debug | info | warn | error
  source text NOT NULL,
  message text NOT NULL,
  context jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS system_logs_created_idx ON system_logs (created_at DESC);

-- Generel jobkø (Vercel Functions + Cron)
CREATE TABLE IF NOT EXISTS jobs (
  id bigserial PRIMARY KEY,
  type text NOT NULL,
  status job_status NOT NULL DEFAULT 'PENDING',
  idempotency_key text UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}',
  result jsonb,
  product_id bigint REFERENCES products(id) ON DELETE SET NULL,
  video_project_id bigint REFERENCES video_projects(id) ON DELETE SET NULL,
  endpoint_id text,
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_by text,
  locked_until timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS jobs_claim_idx ON jobs (status, run_at);
CREATE INDEX IF NOT EXISTS jobs_created_idx ON jobs (created_at DESC);

INSERT INTO publishing_schedule (slot_time) VALUES ('09:00'), ('17:00')
  ON CONFLICT (slot_time) DO NOTHING;
