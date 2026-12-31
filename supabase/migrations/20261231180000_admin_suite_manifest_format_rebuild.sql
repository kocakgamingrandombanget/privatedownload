-- One-time rebuild path for current Admin Suite artifacts created before the
-- Script API manifest dependency was normalized to X.Y.Z-beta.
-- Preserve every old build row and GitHub asset as history; never overwrite it.

alter table public.admin_suite_v2_builds
  add column if not exists manifest_format_rebuild_available boolean not null default false,
  add column if not exists rebuild_of uuid references public.admin_suite_v2_builds(id) on delete set null;

-- Only READY artifacts for the currently active source revision need replacement.
-- Make them history-only immediately, while granting one rebuild for each
-- member / addon version / Minecraft target / platform combination.
update public.admin_suite_v2_builds as build
set is_downloadable = false,
    manifest_format_rebuild_available = exists (
      select 1 from public.admin_suite_v2_sources as source
      where source.id = build.source_id
        and source.status = 'READY'
        and source.is_current = true
    )
where build.status = 'READY'
  and build.is_downloadable = true
  and build.api_track is null;

create index if not exists idx_admin_suite_v2_manifest_rebuild_available
  on public.admin_suite_v2_builds(member_id, source_id, platform)
  where manifest_format_rebuild_available = true;

-- Queue the replacement as a new row. The previous artifact stays intact and
-- retained only as history; the old rebuild permission is consumed only
-- after the new package has successfully completed.
create or replace function public.queue_admin_suite_v2_manifest_format_rebuild(
  p_old_build_id uuid,
  p_member_id bigint,
  p_gamertag text,
  p_license_token text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
set search_path = public
as $function$
declare
  old_build public.admin_suite_v2_builds%rowtype;
  source_row public.admin_suite_v2_sources%rowtype;
  new_build_id uuid;
begin
  if p_member_id is null
     or nullif(btrim(p_gamertag), '') is null
     or nullif(p_license_token, '') is null
     or p_expires_at is null
     or p_expires_at <= now() then
    raise exception 'Invalid member rebuild request.';
  end if;

  select * into old_build
  from public.admin_suite_v2_builds
  where id = p_old_build_id
  for update;

  if not found
     or old_build.member_id <> p_member_id
     or lower(btrim(old_build.gamertag)) <> lower(btrim(p_gamertag))
     or old_build.status <> 'READY'
     or old_build.is_downloadable = true
     or old_build.manifest_format_rebuild_available is not true
     or old_build.api_track is not null then
    raise exception 'This artifact is not eligible for its one-time manifest-format rebuild.';
  end if;

  if exists (
    select 1 from public.admin_suite_v2_builds active
    where active.rebuild_of = old_build.id
      and active.status in ('QUEUED', 'BUILDING')
  ) then
    raise exception 'The corrected package rebuild is already queued or running.';
  end if;

  select * into source_row
  from public.admin_suite_v2_sources
  where id = old_build.source_id
  for share;

  if not found
     or source_row.status <> 'READY'
     or source_row.is_current is not true
     or source_row.source_commit is distinct from old_build.source_commit
     or source_row.version_name is distinct from old_build.version_name
     or source_row.target_minecraft_version is distinct from old_build.target_minecraft_version then
    raise exception 'The source revision for this artifact is no longer active.';
  end if;

  insert into public.admin_suite_v2_builds (
    source_id, member_id, gamertag, version_name, source_commit,
    target_minecraft_version, api_track, script_server_version,
    script_server_ui_version, platform, license_token, status,
    is_downloadable, protection_metadata, requested_at, expires_at,
    rebuild_of
  ) values (
    old_build.source_id, old_build.member_id, old_build.gamertag,
    old_build.version_name, old_build.source_commit,
    old_build.target_minecraft_version, null, null, null,
    old_build.platform, p_license_token, 'QUEUED',
    true, '{}'::jsonb, now(), p_expires_at, old_build.id
  )
  returning id into new_build_id;

  return new_build_id;
end;
$function$;

-- Complete a replacement and consume the old row's rebuild permission in one
-- transaction. A failed workflow leaves the old row eligible for retry.
create or replace function public.complete_admin_suite_v2_manifest_format_rebuild(
  p_build_id uuid,
  p_github_release_tag text,
  p_github_asset_id bigint,
  p_artifact_sha256 text,
  p_artifact_size bigint,
  p_script_server_version text,
  p_script_server_ui_version text,
  p_protection_metadata jsonb
)
returns boolean
language plpgsql
set search_path = public
as $function$
declare
  new_build public.admin_suite_v2_builds%rowtype;
  old_build public.admin_suite_v2_builds%rowtype;
begin
  select * into new_build
  from public.admin_suite_v2_builds
  where id = p_build_id
  for update;

  if not found
     or new_build.status <> 'BUILDING'
     or new_build.rebuild_of is null
     or new_build.api_track is not null
     or p_github_asset_id is null or p_github_asset_id <= 0
     or p_artifact_size is null or p_artifact_size <= 0
     or coalesce(p_github_release_tag, '') = ''
     or coalesce(p_artifact_sha256, '') !~ '^[a-f0-9]{64}$'
     or coalesce(p_script_server_version, '') = '' then
    raise exception 'Invalid or stale manifest-format rebuild completion.';
  end if;

  select * into old_build
  from public.admin_suite_v2_builds
  where id = new_build.rebuild_of
  for update;

  if not found then
    raise exception 'The previous artifact row for this rebuild no longer exists.';
  end if;

  if old_build.member_id <> new_build.member_id
     or old_build.source_id <> new_build.source_id
     or old_build.version_name <> new_build.version_name
     or old_build.target_minecraft_version <> new_build.target_minecraft_version
     or old_build.platform <> new_build.platform
     or old_build.manifest_format_rebuild_available is not true
     or old_build.is_downloadable is true then
    raise exception 'The previous artifact no longer has an available rebuild permission.';
  end if;

  perform 1
  from public.admin_suite_v2_sources source
  where source.id = new_build.source_id
    and source.status = 'READY'
    and source.is_current is true
    and source.source_commit = new_build.source_commit
  for share;

  if not found then
    raise exception 'The source revision is no longer active; the replacement build cannot be published.';
  end if;

  update public.admin_suite_v2_builds
  set manifest_format_rebuild_available = false
  where id = old_build.id;

  update public.admin_suite_v2_builds
  set status = 'READY',
      github_release_tag = p_github_release_tag,
      github_asset_id = p_github_asset_id,
      artifact_sha256 = p_artifact_sha256,
      artifact_size = p_artifact_size,
      is_downloadable = true,
      script_server_version = p_script_server_version,
      script_server_ui_version = nullif(p_script_server_ui_version, ''),
      protection_metadata = coalesce(p_protection_metadata, '{}'::jsonb),
      license_token = '[REDACTED]',
      error_message = null,
      completed_at = now()
  where id = new_build.id and status = 'BUILDING';

  return true;
end;
$function$;

revoke all on function public.queue_admin_suite_v2_manifest_format_rebuild(uuid, bigint, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.complete_admin_suite_v2_manifest_format_rebuild(uuid, text, bigint, text, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.queue_admin_suite_v2_manifest_format_rebuild(uuid, bigint, text, text, timestamptz) to service_role;
grant execute on function public.complete_admin_suite_v2_manifest_format_rebuild(uuid, text, bigint, text, bigint, text, text, jsonb) to service_role;
