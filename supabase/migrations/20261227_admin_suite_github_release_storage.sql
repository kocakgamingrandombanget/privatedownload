-- Store private GitHub Release metadata for member-personal Admin Suite packages.
-- Existing Supabase Storage paths remain intact for legacy builds.
alter table public.admin_suite_personal_builds
  add column if not exists github_release_id bigint,
  add column if not exists github_release_tag text,
  add column if not exists github_bds_asset_id bigint,
  add column if not exists github_realms_asset_id bigint;

create index if not exists idx_admin_suite_personal_builds_github_release
  on public.admin_suite_personal_builds (github_release_id)
  where github_release_id is not null;
