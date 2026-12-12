-- Automatisk produktkilde direkte fra butikkens offentlige katalog (når Partner-Ads-feed mangler feedid).
--   shopify: /collections/<trending>/products.json – rækkefølgen i "populære produkter" bruges som trend-signal
--   sitemap: sitemap.xml + schema.org Product (JSON-LD) på produktsiderne – roterende udsnit pr. dag
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS catalog_url text;
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS catalog_type text;          -- shopify | sitemap
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS trending_collection text;   -- shopify collection-handle
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS catalog_cursor int NOT NULL DEFAULT 0;

ALTER TABLE products ADD COLUMN IF NOT EXISTS trend_rank int;   -- 1 = mest populær hos butikken
ALTER TABLE products ADD COLUMN IF NOT EXISTS source text;      -- feed | shopify | sitemap

-- Luxbaby.dk (Shopify) – affiliate-link fra Partner-Ads: partnerid 52168, bannerid 106900
UPDATE affiliate_programs SET
  catalog_url = COALESCE(catalog_url, 'https://luxbaby.dk'),
  catalog_type = COALESCE(catalog_type, 'shopify'),
  trending_collection = COALESCE(trending_collection, 'populaere-produkter'),
  deeplink_template = COALESCE(deeplink_template, 'https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl={url}')
WHERE network = 'partner-ads' AND external_program_id = '10904';

-- Babysam.dk – sitemap + produktsider (bannerid indsættes via affiliate-link i dashboardet)
UPDATE affiliate_programs SET
  catalog_url = COALESCE(catalog_url, 'https://www.babysam.dk'),
  catalog_type = COALESCE(catalog_type, 'sitemap')
WHERE network = 'partner-ads' AND external_program_id = '7013';

INSERT INTO system_settings (key, value, updated_at) VALUES ('partnerads_partner_id', '"52168"'::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
WHERE system_settings.value = '""'::jsonb;
