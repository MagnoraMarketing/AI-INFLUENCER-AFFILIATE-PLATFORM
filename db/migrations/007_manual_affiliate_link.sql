-- Eget affiliate-link pr. produkt (redigeres på Produkter-siden). Overskrives aldrig af import.
ALTER TABLE products ADD COLUMN IF NOT EXISTS manual_affiliate_url text;
