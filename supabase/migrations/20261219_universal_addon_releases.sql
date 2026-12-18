-- Upgrade existing Heraclaus Studio databases to universal bilingual addon releases.
-- Run once in Supabase SQL Editor before deploying the updated frontend/API.

ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS title_en text default '';
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS title_id text default '';
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS subtitle_en text default '';
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS subtitle_id text default '';
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS description_en text default '';
ALTER TABLE public.addons ADD COLUMN IF NOT EXISTS description_id text default '';

ALTER TABLE public.releases ADD COLUMN IF NOT EXISTS addon_id text default 'heraclaus-suite';
ALTER TABLE public.releases ADD COLUMN IF NOT EXISTS download_realms_url text default '';
ALTER TABLE public.releases ADD COLUMN IF NOT EXISTS download_bds_url text default '';
UPDATE public.releases SET addon_id = 'heraclaus-suite' WHERE addon_id IS NULL OR btrim(addon_id) = '';
ALTER TABLE public.releases ALTER COLUMN addon_id SET DEFAULT 'heraclaus-suite';
ALTER TABLE public.releases ALTER COLUMN addon_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_releases_addon_sort ON public.releases (addon_id, sort_order DESC, id DESC);

UPDATE public.addons
SET category = CASE lower(category)
    WHEN 'suite' THEN 'Script'
    WHEN 'utility' THEN 'Tool'
    WHEN 'gameplay' THEN 'Addon'
    WHEN 'visual' THEN 'Texture'
    WHEN 'ui' THEN 'UI'
    ELSE category
END
WHERE lower(category) IN ('suite', 'utility', 'gameplay', 'visual', 'ui');

UPDATE public.addons
SET title_en = COALESCE(NULLIF(title_en, ''), title),
    title_id = COALESCE(NULLIF(title_id, ''), title),
    subtitle_en = COALESCE(NULLIF(subtitle_en, ''), subtitle),
    subtitle_id = COALESCE(NULLIF(subtitle_id, ''), subtitle),
    description_en = COALESCE(NULLIF(description_en, ''), description),
    description_id = COALESCE(NULLIF(description_id, ''), description);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'releases_addon_id_fkey') THEN
        ALTER TABLE public.releases
            ADD CONSTRAINT releases_addon_id_fkey
            FOREIGN KEY (addon_id) REFERENCES public.addons(id) ON DELETE RESTRICT;
    END IF;
END $$;


ALTER TABLE public.vouchers ADD COLUMN IF NOT EXISTS description_en text default '';
ALTER TABLE public.vouchers ADD COLUMN IF NOT EXISTS description_id text default '';
UPDATE public.vouchers
SET description_en = COALESCE(NULLIF(description_en, ''), description),
    description_id = COALESCE(NULLIF(description_id, ''), description);
ALTER TABLE public.addons ALTER COLUMN category SET DEFAULT 'Addon';
