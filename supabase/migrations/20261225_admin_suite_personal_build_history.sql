-- Persist each member's successful personal build against one Admin Suite release.
alter table public.releases add column if not exists source_ref text;
update public.releases set source_ref = 'main'
where addon_id = 'heraclaus-suite' and (source_ref is null or btrim(source_ref) = '');

alter table public.admin_suite_personal_builds
  add column if not exists release_id bigint,
  add column if not exists release_version text,
  add column if not exists source_ref text;

-- Bind each member's latest completed package to the latest published release.
with latest_suite_release as (
  select id, version_name, source_ref from public.releases
  where addon_id = 'heraclaus-suite'
  order by release_date desc nulls last, id desc limit 1
),
latest_ready_build as (
  select id, row_number() over (partition by member_id order by requested_at desc, id desc) as position
  from public.admin_suite_personal_builds where status = 'READY' and release_id is null
)
update public.admin_suite_personal_builds as builds
set release_id = release.id, release_version = release.version_name, source_ref = coalesce(nullif(release.source_ref, ''), 'main')
from latest_ready_build as latest, latest_suite_release as release
where builds.id = latest.id and latest.position = 1;

create unique index if not exists idx_admin_suite_personal_builds_member_release
  on public.admin_suite_personal_builds (member_id, release_id) where release_id is not null;
create unique index if not exists idx_admin_suite_personal_builds_member_version
  on public.admin_suite_personal_builds (member_id, lower(release_version)) where release_version is not null;
create index if not exists idx_admin_suite_personal_builds_member_release_history
  on public.admin_suite_personal_builds (member_id, requested_at desc);
