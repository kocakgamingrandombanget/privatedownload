-- Independent patch lifecycle for every Admin Suite semantic release.
-- Historical personal artifacts remain in the database but are never downloadable.
alter table public.admin_suite_v2_builds
  add column if not exists is_downloadable boolean not null default false;

-- Only newly generated personal builds may be downloaded. One build per member,
-- addon version, target Minecraft version, and platform (BDS / REALMS).
create unique index if not exists uq_admin_suite_v2_builds_member_version_target_platform
  on public.admin_suite_v2_builds(member_id, version_name, target_minecraft_version, platform)
  where api_track is null and is_downloadable = true;

-- The previous implementation enforced one current source globally. Remove that
-- restriction; the existing per-version partial unique index remains authoritative.
drop index if exists public.uq_admin_suite_v2_sources_single_current;

-- Re-enable the newest READY source revision independently for each semantic
-- addon version. Older revisions stay archived and their existing build files
-- remain history-only because is_downloadable defaults to false.
with ranked as (
  select id,
         row_number() over (
           partition by version_name
           order by revision_number desc, release_date desc, created_at desc
         ) as revision_rank
  from public.admin_suite_v2_sources
  where status = 'READY'
)
update public.admin_suite_v2_sources source
set is_current = (ranked.revision_rank = 1),
    updated_at = now()
from ranked
where ranked.id = source.id;
