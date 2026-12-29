-- Regular addon release package uploads.
-- Changelog/release rows stay append-only through the admin API.
-- Uploaded .mcpack/.mcaddon packages are publicly downloadable; upload URLs
-- are issued only by the authenticated admin Edge Function.

ALTER TABLE public.releases
  ADD COLUMN IF NOT EXISTS download_file_path text,
  ADD COLUMN IF NOT EXISTS download_file_name text,
  ADD COLUMN IF NOT EXISTS download_file_size bigint,
  ADD COLUMN IF NOT EXISTS download_file_mime text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_releases_download_file_path
  ON public.releases (download_file_path)
  WHERE download_file_path IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'addon-release-files',
  'addon-release-files',
  true,
  104857600,
  ARRAY[
    'application/octet-stream',
    'application/zip',
    'application/x-zip-compressed',
    'application/vnd.minecraft.mcpack',
    'application/vnd.minecraft.mcaddon'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 104857600,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

COMMENT ON COLUMN public.releases.download_file_path IS
  'Supabase Storage object path for an uploaded regular addon .mcpack or .mcaddon release package.';
COMMENT ON COLUMN public.releases.download_file_name IS
  'Original filename of the uploaded regular addon release package.';
COMMENT ON COLUMN public.releases.download_file_size IS
  'Uploaded regular addon release package size in bytes.';
COMMENT ON COLUMN public.releases.download_file_mime IS
  'MIME type stored for an uploaded regular addon release package.';
