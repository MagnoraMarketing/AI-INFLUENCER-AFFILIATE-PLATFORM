-- fal.ai er erstattet af Hugging Face (gratis ZeroGPU). Gamle fal-tabeller fjernes.
DROP TABLE IF EXISTS fal_usage_logs;
DROP TABLE IF EXISTS free_credit_snapshots;
DROP TABLE IF EXISTS fal_endpoints;
DO $$ BEGIN
  ALTER TABLE video_generations RENAME COLUMN fal_request_id TO provider_ref;
EXCEPTION WHEN undefined_column THEN NULL; END $$;
DELETE FROM system_settings WHERE key LIKE 'fal\_%';
DELETE FROM jobs WHERE type LIKE 'fal.%' AND status <> 'PROCESSING';

-- Medielager i Postgres (ingen ekstern lagertjeneste nødvendig). Filer deles i bidder.
-- Store filer slettes automatisk efter publicering / udløb.
CREATE TABLE IF NOT EXISTS media_files (
  id bigserial PRIMARY KEY,
  kind text NOT NULL, -- reference | clip | audio | final | thumbnail
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  chunks int NOT NULL DEFAULT 0,
  sha256 text,
  video_project_id bigint REFERENCES video_projects(id) ON DELETE CASCADE,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS media_chunks (
  media_id bigint NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  idx int NOT NULL,
  data text NOT NULL, -- base64
  PRIMARY KEY (media_id, idx)
);
CREATE INDEX IF NOT EXISTS media_files_expires_idx ON media_files (expires_at) WHERE expires_at IS NOT NULL;
ALTER TABLE video_assets ADD COLUMN IF NOT EXISTS media_id bigint REFERENCES media_files(id) ON DELETE SET NULL;
ALTER TABLE influencer_assets ADD COLUMN IF NOT EXISTS media_id bigint REFERENCES media_files(id) ON DELETE SET NULL;
