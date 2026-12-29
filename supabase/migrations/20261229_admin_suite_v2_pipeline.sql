-- Replace the legacy Admin Suite personal-build pipeline with one source-pinned .mcaddon flow.
-- Generic addon release records remain intact; only Admin Suite pipeline tables/columns are retired.

create table if not exists public.admin_suite_v2_sources (
  id uuid primary key default gen_random_uuid(),
  release_id bigint references public.releases(id) on delete set null,
  version_name text not null check (char_length(btrim(version_name)) between 1 and 40),
  revision_number integer not null default 1 check (revision_number >= 1),
  revision_kind text not null default 'RELEASE' check (revision_kind in ('RELEASE','PATCH')),
  supersedes_source_id uuid references public.admin_suite_v2_sources(id) on delete restrict,
  is_current boolean not null default true,
  release_date date not null default current_date,
  notes_en text not null default '',
  notes_id text not null default '',
  release_metadata jsonb not null default '{}'::jsonb,
  status text not null default 'IMPORT_QUEUED'
    check (status in ('IMPORT_QUEUED','IMPORTING','SCANNING','READY','SCAN_FAILED','FAILED','DISABLED')),
  upload_path text,
  source_commit text,
  source_tag text,
  source_manifest jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_admin_suite_v2_sources_status_created
  on public.admin_suite_v2_sources(status, release_date desc, created_at desc);
create unique index if not exists idx_admin_suite_v2_sources_version_revision
  on public.admin_suite_v2_sources(version_name, revision_number);
create unique index if not exists idx_admin_suite_v2_sources_one_current_revision
  on public.admin_suite_v2_sources(version_name) where is_current;
create index if not exists idx_admin_suite_v2_sources_revision_history
  on public.admin_suite_v2_sources(version_name, revision_number desc);
create unique index if not exists idx_admin_suite_v2_sources_commit
  on public.admin_suite_v2_sources(source_commit) where source_commit is not null;

create table if not exists public.admin_suite_v2_compatibility (
  source_id uuid not null references public.admin_suite_v2_sources(id) on delete cascade,
  source_commit text not null,
  target_minecraft_version text not null,
  api_track text not null check (api_track in ('stable','beta')),
  platform text not null check (platform in ('BDS','REALMS')),
  script_server_version text not null,
  script_server_ui_version text not null,
  min_engine_version text not null,
  status text not null default 'SCAN_FAILED'
    check (status in ('VERIFIED','UNAVAILABLE','SCAN_FAILED')),
  source_url text,
  verification_details jsonb not null default '{}'::jsonb,
  scanned_at timestamptz not null default now(),
  primary key(source_id, target_minecraft_version, api_track, platform),
  constraint admin_suite_v2_compatibility_realms_stable_only
    check (platform <> 'REALMS' or api_track = 'stable' or status <> 'VERIFIED')
);
create index if not exists idx_admin_suite_v2_compatibility_available
  on public.admin_suite_v2_compatibility(source_id, api_track, platform, status, target_minecraft_version desc);

create table if not exists public.admin_suite_v2_builds (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.admin_suite_v2_sources(id) on delete restrict,
  member_id bigint not null references public.members(id) on delete cascade,
  gamertag text not null check (char_length(gamertag) between 1 and 32),
  version_name text not null,
  source_commit text not null,
  target_minecraft_version text not null,
  api_track text not null check (api_track in ('stable','beta')),
  platform text not null check (platform in ('BDS','REALMS')),
  script_server_version text not null,
  script_server_ui_version text not null,
  license_token text not null,
  status text not null default 'QUEUED'
    check (status in ('QUEUED','BUILDING','READY','FAILED')),
  github_release_tag text,
  github_asset_id bigint,
  artifact_sha256 text,
  artifact_size bigint,
  protection_metadata jsonb not null default '{}'::jsonb,
  error_message text,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  unique(member_id, source_id, gamertag, target_minecraft_version, api_track, platform)
);
create index if not exists idx_admin_suite_v2_builds_member_requested
  on public.admin_suite_v2_builds(member_id, requested_at desc);
create unique index if not exists idx_admin_suite_v2_builds_one_active_member
  on public.admin_suite_v2_builds(member_id) where status in ('QUEUED','BUILDING');

create table if not exists public.admin_suite_v2_download_events (
  id bigint generated always as identity primary key,
  build_id uuid not null references public.admin_suite_v2_builds(id) on delete cascade,
  member_id bigint not null references public.members(id) on delete cascade,
  downloaded_at timestamptz not null default now()
);
create index if not exists idx_admin_suite_v2_download_events_build
  on public.admin_suite_v2_download_events(build_id, downloaded_at desc);

alter table public.admin_suite_v2_sources enable row level security;
alter table public.admin_suite_v2_compatibility enable row level security;
alter table public.admin_suite_v2_builds enable row level security;
alter table public.admin_suite_v2_download_events enable row level security;
revoke all on public.admin_suite_v2_sources, public.admin_suite_v2_compatibility,
  public.admin_suite_v2_builds, public.admin_suite_v2_download_events from anon, authenticated;
grant all on public.admin_suite_v2_sources, public.admin_suite_v2_compatibility,
  public.admin_suite_v2_builds, public.admin_suite_v2_download_events to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('admin-suite-v2-source-uploads','admin-suite-v2-source-uploads',false,52428800,
  array['application/zip','application/x-zip-compressed','application/octet-stream'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

-- Archive legacy Admin Suite build history instead of destroying it.
-- No V2 endpoint reads these tables; they remain available for audit/history only.
alter table if exists public.admin_suite_personal_builds
  rename to admin_suite_personal_builds_legacy_archive;
alter table if exists public.admin_suite_personal_build_download_events
  rename to admin_suite_personal_build_download_events_legacy_archive;
alter table if exists public.admin_suite_release_compatibility
  rename to admin_suite_release_compatibility_legacy_archive;
alter table public.releases
  drop column if exists source_ref,
  drop column if exists source_commit,
  drop column if exists source_tag,
  drop column if exists source_status,
  drop column if exists source_error;

-- Keep the existing Library download counter RPC functional after legacy-table archival.
-- Aggregate archived historical downloads together with new V2 downloads.
create or replace function public.get_admin_suite_personal_download_totals()
returns table (release_id bigint, total_downloads bigint)
language sql
security definer
set search_path = public
as $admin_suite_download_totals$
  select totals.release_id, sum(totals.total_downloads)::bigint
  from (
    select source.release_id, count(event.id)::bigint as total_downloads
    from public.admin_suite_v2_builds build
    join public.admin_suite_v2_sources source on source.id = build.source_id
    left join public.admin_suite_v2_download_events event on event.build_id = build.id
    where source.release_id is not null
    group by source.release_id

    union all

    select legacy.release_id, count(event.id)::bigint as total_downloads
    from public.admin_suite_personal_builds_legacy_archive legacy
    left join public.admin_suite_personal_build_download_events_legacy_archive event on event.build_id = legacy.id
    where legacy.release_id is not null
    group by legacy.release_id
  ) totals
  group by totals.release_id;
$admin_suite_download_totals$;
revoke all on function public.get_admin_suite_personal_download_totals() from public, anon, authenticated;
grant execute on function public.get_admin_suite_personal_download_totals() to service_role;

