-- Admin Suite v2 no longer scans Minecraft/API compatibility.
-- Each immutable source revision stores the exact target selected by the admin.
alter table public.admin_suite_v2_sources
  add column if not exists target_minecraft_version text;

update public.admin_suite_v2_sources s
set target_minecraft_version = coalesce(
  case
    when btrim(coalesce(s.release_metadata->>'mc_version', '')) ~ '^[0-9]+[.][0-9]+[.][0-9]+$'
      then btrim(s.release_metadata->>'mc_version')
    else null
  end,
  (
    select case
      when btrim(coalesce(r.mc_version, '')) ~ '^[0-9]+[.][0-9]+[.][0-9]+$'
        then btrim(r.mc_version)
      else null
    end
    from public.releases r
    where r.id = s.release_id
    limit 1
  )
)
where s.target_minecraft_version is null;

alter table public.admin_suite_v2_sources
  drop constraint if exists admin_suite_v2_sources_target_minecraft_version_format;
alter table public.admin_suite_v2_sources
  add constraint admin_suite_v2_sources_target_minecraft_version_format
  check (
    target_minecraft_version is null
    or target_minecraft_version ~ '^[0-9]+[.][0-9]+[.][0-9]+$'
  );

create index if not exists idx_admin_suite_v2_sources_target_version
  on public.admin_suite_v2_sources(target_minecraft_version)
  where target_minecraft_version is not null;

-- API-track and resolved package versions were scanner-only fields. Keep old values
-- for historical build rows, but allow new source-defined builds to leave them null.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_suite_v2_builds'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%api_track%'
  loop
    execute format('alter table public.admin_suite_v2_builds drop constraint %I', constraint_row.conname);
  end loop;
end $$;

alter table public.admin_suite_v2_builds
  alter column api_track drop not null,
  alter column script_server_version drop not null,
  alter column script_server_ui_version drop not null;

-- Preserve old Stable/Beta history rows and add a unique path for new rows that
-- intentionally have api_track = NULL.
create unique index if not exists uq_admin_suite_v2_builds_member_source_owner_target_platform
  on public.admin_suite_v2_builds(member_id, source_id, gamertag, target_minecraft_version, platform)
  where api_track is null;

-- The matrix is no longer consulted by publication, member catalog, or builds.
drop table if exists public.admin_suite_v2_compatibility;
