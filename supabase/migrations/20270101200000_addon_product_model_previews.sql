-- Associate generated 3D previews with the normal addon product.
-- Binary source and sanitized preview remain in the private GitHub asset repository.
ALTER TABLE public.npc_preview_packages
  ADD COLUMN IF NOT EXISTS addon_id text REFERENCES public.addons(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_npc_preview_product_ready
  ON public.npc_preview_packages (addon_id, status, processed_at DESC)
  WHERE addon_id IS NOT NULL;

ALTER TABLE public.npc_preview_packages
  DROP CONSTRAINT IF EXISTS npc_preview_packages_source_asset_name_check;

ALTER TABLE public.npc_preview_packages
  ADD CONSTRAINT npc_preview_packages_source_asset_name_check
  CHECK (source_asset_name ~ '^[A-Za-z0-9._-]{1,180}\\.(mcaddon|mcpack|zip)$');
