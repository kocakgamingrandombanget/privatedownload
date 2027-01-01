-- NPC Preview metadata only. Original and processed binary files remain in the private
-- heraclaus-npc-assets GitHub repository; this migration creates no Supabase Storage objects
-- and performs no legacy NPC data migration (there are no prior NPC uploads).

CREATE TABLE IF NOT EXISTS public.npc_preview_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_file_name text NOT NULL,
  source_file_size bigint NOT NULL,
  source_sha256 text NOT NULL,
  source_repository text NOT NULL,
  source_release_id bigint NOT NULL,
  source_release_tag text NOT NULL,
  source_asset_id bigint NOT NULL,
  source_asset_name text NOT NULL,
  status text NOT NULL DEFAULT 'PROCESSING',
  parser_version text,
  renderer_compatibility_version text,
  preview_release_id bigint,
  preview_release_tag text,
  preview_asset_id bigint,
  preview_asset_name text,
  preview_sha256 text,
  preview_size_bytes bigint,
  entity_count integer NOT NULL DEFAULT 0,
  validation_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  published_at timestamptz,
  published_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT npc_preview_packages_status_check
    CHECK (status IN ('PROCESSING', 'FAILED', 'DRAFT', 'PUBLISHED', 'ARCHIVED')),
  CONSTRAINT npc_preview_packages_source_size_check
    CHECK (source_file_size BETWEEN 4 AND 104857600),
  CONSTRAINT npc_preview_packages_source_sha256_check
    CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  CONSTRAINT npc_preview_packages_source_repository_check
    CHECK (source_repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'),
  CONSTRAINT npc_preview_packages_source_release_id_check
    CHECK (source_release_id > 0),
  CONSTRAINT npc_preview_packages_source_asset_id_check
    CHECK (source_asset_id > 0),
  CONSTRAINT npc_preview_packages_source_tag_check
    CHECK (source_release_tag ~ '^npc-source-[A-Za-z0-9._-]{1,80}$'),
  CONSTRAINT npc_preview_packages_source_asset_name_check
    CHECK (
      source_asset_name ~ '^[A-Za-z0-9._-]{1,180}\.(mcaddon|zip)$'
    ),
  CONSTRAINT npc_preview_packages_preview_metadata_check
    CHECK (
      status NOT IN ('DRAFT', 'PUBLISHED')
      OR (
        preview_release_id IS NOT NULL AND preview_release_id > 0
        AND preview_release_tag IS NOT NULL
        AND preview_release_tag ~ '^npc-preview-[A-Fa-f0-9-]{16,64}$'
        AND preview_asset_id IS NOT NULL AND preview_asset_id > 0
        AND preview_asset_name = 'preview.zip'
        AND preview_sha256 IS NOT NULL AND preview_sha256 ~ '^[a-f0-9]{64}$'
        AND preview_size_bytes IS NOT NULL AND preview_size_bytes BETWEEN 1 AND 268435456
        AND entity_count > 0
      )
    ),
  CONSTRAINT npc_preview_packages_entity_count_check
    CHECK (entity_count BETWEEN 0 AND 5000)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_npc_preview_source_asset
  ON public.npc_preview_packages (source_repository, source_asset_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_npc_preview_tag
  ON public.npc_preview_packages (source_release_tag);
CREATE UNIQUE INDEX IF NOT EXISTS idx_npc_preview_output_asset
  ON public.npc_preview_packages (source_repository, preview_asset_id)
  WHERE preview_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_npc_preview_packages_status_created
  ON public.npc_preview_packages (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.npc_preview_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id uuid NOT NULL REFERENCES public.npc_preview_packages(id) ON DELETE CASCADE,
  entity_id text NOT NULL,
  entity_key text NOT NULL,
  client_entity_path text NOT NULL,
  display_name text NOT NULL,
  category text NOT NULL DEFAULT 'NPC',
  sort_order integer NOT NULL DEFAULT 0,
  default_animation text NOT NULL,
  default_selection jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT npc_preview_entities_entity_id_check
    CHECK (length(btrim(entity_id)) BETWEEN 1 AND 256),
  CONSTRAINT npc_preview_entities_entity_key_check
    CHECK (entity_key ~ '^[a-f0-9]{20}
      length(client_entity_path) BETWEEN 1 AND 512
      AND client_entity_path !~ '(^/|(^|/)\.\.?(/|$)|\\)'
    ),
  CONSTRAINT npc_preview_entities_display_name_check
    CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
  CONSTRAINT npc_preview_entities_category_check
    CHECK (length(btrim(category)) BETWEEN 1 AND 40),
  CONSTRAINT npc_preview_entities_sort_order_check
    CHECK (sort_order BETWEEN 0 AND 100000),
  CONSTRAINT npc_preview_entities_default_animation_check
    CHECK (length(btrim(default_animation)) BETWEEN 1 AND 256),
  CONSTRAINT npc_preview_entities_default_selection_check
    CHECK (jsonb_typeof(default_selection) = 'object'),
  CONSTRAINT npc_preview_entities_package_path_unique
    UNIQUE (package_id, client_entity_path),
  CONSTRAINT npc_preview_entities_package_key_unique
    UNIQUE (package_id, entity_key)
);

CREATE INDEX IF NOT EXISTS idx_npc_preview_entities_package_sort
  ON public.npc_preview_entities (package_id, sort_order, created_at);

ALTER TABLE public.npc_preview_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.npc_preview_entities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.npc_preview_packages FROM anon, authenticated;
REVOKE ALL ON public.npc_preview_entities FROM anon, authenticated;
GRANT ALL ON public.npc_preview_packages TO service_role;
GRANT ALL ON public.npc_preview_entities TO service_role;

COMMENT ON TABLE public.npc_preview_packages IS
  'NPC preview package metadata and private GitHub Release references only. No binary package data is stored in Supabase.';
COMMENT ON TABLE public.npc_preview_entities IS
  'NPC/entity catalog metadata extracted from a fully validated private preview package.';
),
  CONSTRAINT npc_preview_entities_path_check
    CHECK (
      length(client_entity_path) BETWEEN 1 AND 512
      AND client_entity_path !~ '(^/|(^|/)\.\.?(/|$)|\\)'
    ),
  CONSTRAINT npc_preview_entities_display_name_check
    CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
  CONSTRAINT npc_preview_entities_category_check
    CHECK (length(btrim(category)) BETWEEN 1 AND 40),
  CONSTRAINT npc_preview_entities_sort_order_check
    CHECK (sort_order BETWEEN 0 AND 100000),
  CONSTRAINT npc_preview_entities_default_animation_check
    CHECK (length(btrim(default_animation)) BETWEEN 1 AND 256),
  CONSTRAINT npc_preview_entities_default_selection_check
    CHECK (jsonb_typeof(default_selection) = 'object'),
  CONSTRAINT npc_preview_entities_package_path_unique
    UNIQUE (package_id, client_entity_path)
);

CREATE INDEX IF NOT EXISTS idx_npc_preview_entities_package_sort
  ON public.npc_preview_entities (package_id, sort_order, created_at);

ALTER TABLE public.npc_preview_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.npc_preview_entities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.npc_preview_packages FROM anon, authenticated;
REVOKE ALL ON public.npc_preview_entities FROM anon, authenticated;
GRANT ALL ON public.npc_preview_packages TO service_role;
GRANT ALL ON public.npc_preview_entities TO service_role;

COMMENT ON TABLE public.npc_preview_packages IS
  'NPC preview package metadata and private GitHub Release references only. No binary package data is stored in Supabase.';
COMMENT ON TABLE public.npc_preview_entities IS
  'NPC/entity catalog metadata extracted from a fully validated private preview package.';
