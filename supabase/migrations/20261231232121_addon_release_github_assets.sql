-- Store regular addon release packages as private GitHub Release Assets.
-- Supabase keeps metadata and references only; it never stores the package binary.
-- Existing Supabase Storage objects remain readable until a separately approved migration.

ALTER TABLE public.releases
  ADD COLUMN IF NOT EXISTS download_storage_provider text,
  ADD COLUMN IF NOT EXISTS github_repository text,
  ADD COLUMN IF NOT EXISTS github_release_id bigint,
  ADD COLUMN IF NOT EXISTS github_release_tag text,
  ADD COLUMN IF NOT EXISTS github_asset_id bigint,
  ADD COLUMN IF NOT EXISTS github_asset_name text,
  ADD COLUMN IF NOT EXISTS download_file_sha256 text;

-- Preserve the current delivery route for previously uploaded packages.
UPDATE public.releases
SET download_storage_provider = 'supabase_storage'
WHERE download_file_path IS NOT NULL
  AND download_storage_provider IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'releases_download_storage_provider_check'
      AND conrelid = 'public.releases'::regclass
  ) THEN
    ALTER TABLE public.releases
      ADD CONSTRAINT releases_download_storage_provider_check
      CHECK (
        download_storage_provider IS NULL
        OR download_storage_provider IN ('supabase_storage', 'github_release')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'releases_supabase_storage_path_check'
      AND conrelid = 'public.releases'::regclass
  ) THEN
    ALTER TABLE public.releases
      ADD CONSTRAINT releases_supabase_storage_path_check
      CHECK (
        download_storage_provider IS DISTINCT FROM 'supabase_storage'
        OR (download_file_path IS NOT NULL AND length(btrim(download_file_path)) > 0)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'releases_github_asset_metadata_check'
      AND conrelid = 'public.releases'::regclass
  ) THEN
    ALTER TABLE public.releases
      ADD CONSTRAINT releases_github_asset_metadata_check
      CHECK (
        download_storage_provider IS DISTINCT FROM 'github_release'
        OR (
          download_file_path IS NULL
          AND github_repository IS NOT NULL
          AND github_repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'
          AND github_release_id IS NOT NULL
          AND github_release_id > 0
          AND github_release_tag IS NOT NULL
          AND length(btrim(github_release_tag)) BETWEEN 1 AND 180
          AND github_asset_id IS NOT NULL
          AND github_asset_id > 0
          AND github_asset_name IS NOT NULL
          AND length(btrim(github_asset_name)) BETWEEN 1 AND 180
          AND position('/' IN github_asset_name) = 0
          AND position(chr(92) IN github_asset_name) = 0
          AND github_asset_name !~ '[[:cntrl:]]'
          AND download_file_name IS NOT NULL
          AND github_asset_name = download_file_name
          AND download_file_size IS NOT NULL
          AND download_file_size BETWEEN 1 AND 104857600
          AND download_file_sha256 IS NOT NULL
          AND download_file_sha256 ~ '^[a-f0-9]{64}$'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'releases_download_file_sha256_check'
      AND conrelid = 'public.releases'::regclass
  ) THEN
    ALTER TABLE public.releases
      ADD CONSTRAINT releases_download_file_sha256_check
      CHECK (
        download_file_sha256 IS NULL
        OR download_file_sha256 ~ '^[a-f0-9]{64}$'
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_releases_github_asset_ref
  ON public.releases (github_repository, github_asset_id)
  WHERE github_asset_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_releases_github_release_asset_name
  ON public.releases (github_repository, github_release_tag, github_asset_name)
  WHERE github_asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_releases_download_storage_provider
  ON public.releases (download_storage_provider)
  WHERE download_storage_provider IS NOT NULL;

COMMENT ON COLUMN public.releases.download_storage_provider IS
  'Binary delivery source: legacy Supabase Storage or private GitHub Release Assets. Null means the release has no uploaded package.';
COMMENT ON COLUMN public.releases.github_repository IS
  'Private GitHub repository owner/name containing the release asset; never a public download URL.';
COMMENT ON COLUMN public.releases.github_release_id IS
  'GitHub Release numeric ID for the private addon package.';
COMMENT ON COLUMN public.releases.github_release_tag IS
  'Immutable GitHub Release tag for the private addon package.';
COMMENT ON COLUMN public.releases.github_asset_id IS
  'GitHub Release Asset numeric ID; used by the backend to authorize and locate downloads.';
COMMENT ON COLUMN public.releases.github_asset_name IS
  'Exact asset filename returned by GitHub; must match download_file_name.';
COMMENT ON COLUMN public.releases.download_file_sha256 IS
  'Lowercase SHA-256 digest of the addon package for integrity verification.';
