-- Archive access to every Admin Suite release older than the newest published semantic version.
-- Keep source and personal-build records for audit/history; only the newest release remains active.
with newest_release as (
  select version_name
  from public.admin_suite_v2_sources
  where status = 'READY'
    and version_name ~* '^v?[0-9]+[.][0-9]+[.][0-9]+$'
  order by
    split_part(regexp_replace(version_name, '^v', '', 'i'), '.', 1)::integer desc,
    split_part(regexp_replace(version_name, '^v', '', 'i'), '.', 2)::integer desc,
    split_part(regexp_replace(version_name, '^v', '', 'i'), '.', 3)::integer desc,
    revision_number desc,
    release_date desc,
    created_at desc
  limit 1
)
update public.admin_suite_v2_sources source
set is_current = false,
    updated_at = now()
where source.is_current = true
  and source.version_name <> (select version_name from newest_release);
