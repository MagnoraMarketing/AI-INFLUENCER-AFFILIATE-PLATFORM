-- Kun godkendte Partner-Ads-programmer må bruges.
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS is_approved boolean NOT NULL DEFAULT false;
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS commission_locked boolean NOT NULL DEFAULT false;
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS lead_value numeric(12,2);
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS has_feed boolean NOT NULL DEFAULT false;
ALTER TABLE affiliate_programs ADD COLUMN IF NOT EXISTS description text;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_programs_ext_idx ON affiliate_programs (network, external_program_id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_service boolean NOT NULL DEFAULT false;

-- Godkendte programmer pr. 2026-12-11 med kontoens egne satser (låst mod overskrivning).
INSERT INTO affiliate_programs (network, external_program_id, merchant, category, program_url, commission_type, commission_value,
  lead_value, commission_is_estimate, commission_locked, is_approved, has_feed, cookie_days, status)
VALUES
 ('partner-ads','8901','Basic Clean','Bolig, Have og Interiør','https://www.basicclean.dk/','percent',11.50,NULL,false,true,true,true,40,'Godkendt'),
 ('partner-ads','10702','Dansk Isolering','Bolig, Have og Interiør','https://www.danskisolering.dk','fixed',NULL,300.00,false,true,true,false,40,'Godkendt'),
 ('partner-ads','11254','FindElpriser.dk - indhent 3 eltilbud','Bolig, Have og Interiør','https://findelpriser.dk','fixed',NULL,75.00,false,true,true,false,40,'Godkendt'),
 ('partner-ads','9296','Gardinbus.nu','Bolig, Have og Interiør','https://gardinbus.nu/gardinbus-book/','fixed',NULL,750.00,false,true,true,false,40,'Godkendt'),
 ('partner-ads','5325','Gardinshoppen.dk','Bolig, Have og Interiør','https://www.gardinshoppen.dk','percent',10.00,NULL,false,true,true,true,40,'Godkendt'),
 ('partner-ads','12257','Speed24.dk','Bil, MC, Cykling og Båd','https://speed24.dk','percent',7.00,NULL,false,true,true,true,40,'Godkendt'),
 ('partner-ads','2185','Bodylab','Sport og Fitness','https://www.bodylab.dk/','percent',12.00,NULL,false,true,true,true,30,'Godkendt'),
 ('partner-ads','7013','Babysam.dk','Baby, Børn og Teenager','https://www.babysam.dk/','percent',9.00,NULL,false,true,true,true,28,'Godkendt'),
 ('partner-ads','10904','Luxbaby.dk','Baby, Børn og Teenager','https://luxbaby.dk/','percent',12.00,NULL,false,true,true,true,40,'Godkendt'),
 ('partner-ads','10997','Skoletid.nu','Baby, Børn og Teenager','https://www.skoletid.nu/','percent',5.00,NULL,false,true,true,true,40,'Godkendt'),
 ('partner-ads','6387','Bricksite','Telefoni og Internet','https://bricksite.io','fixed',NULL,450.00,false,true,true,false,40,'Godkendt')
ON CONFLICT (network, merchant) DO UPDATE SET
  external_program_id = EXCLUDED.external_program_id,
  is_approved = true,
  commission_locked = true,
  commission_type = EXCLUDED.commission_type,
  commission_value = EXCLUDED.commission_value,
  lead_value = EXCLUDED.lead_value,
  commission_is_estimate = false,
  has_feed = EXCLUDED.has_feed;

-- Lead-programmer har ingen produktfeed: de præsenteres som "serviceprodukt".
INSERT INTO products (program_id, external_id, merchant, name, description, category, product_url, in_stock, is_service)
SELECT id, 'program-' || external_program_id, merchant,
  CASE merchant
    WHEN 'Dansk Isolering' THEN 'Gratis tilbud på efterisolering'
    WHEN 'FindElpriser.dk - indhent 3 eltilbud' THEN 'Indhent 3 gratis eltilbud'
    WHEN 'Gardinbus.nu' THEN 'Gratis opmåling af gardiner i hjemmet'
    WHEN 'Bricksite' THEN 'Lav din egen hjemmeside'
    ELSE merchant END,
  CASE merchant
    WHEN 'Dansk Isolering' THEN 'Få et uforpligtende tilbud på efterisolering af loft, hulmur eller gulv. Bedre isolering kan sænke varmeregningen.'
    WHEN 'FindElpriser.dk - indhent 3 eltilbud' THEN 'Udfyld én formular og få op til 3 uforpligtende tilbud fra elinstallatører. Det er gratis at indhente tilbud.'
    WHEN 'Gardinbus.nu' THEN 'Gardinbussen kommer hjem til dig med prøver og måler op. Book en gratis og uforpligtende konsultation.'
    WHEN 'Bricksite' THEN 'Byg en hjemmeside eller webshop selv med skabeloner – uden at kunne kode.'
    ELSE NULL END,
  category, program_url, true, true
FROM affiliate_programs
WHERE network='partner-ads' AND commission_type='fixed' AND is_approved
ON CONFLICT (merchant, external_id) DO NOTHING;

ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'redirect';
ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS external_ref text;
ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS network_reported_sale boolean;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_clicks_source_ref_idx ON affiliate_clicks (source, external_ref);
