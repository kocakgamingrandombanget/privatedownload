-- Add optional documentation URL per addon/catalog product (including Admin Suite).
-- When empty, the Docs button is hidden on the catalog card.
ALTER TABLE public.addons
  ADD COLUMN IF NOT EXISTS docs_url text NOT NULL DEFAULT '';
