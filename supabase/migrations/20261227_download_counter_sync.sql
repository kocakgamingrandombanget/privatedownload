-- Reliable Admin Suite personal download tracking and synchronized release counters.
create table if not exists public.admin_suite_personal_build_download_events (
  id bigint generated always as identity primary key,
  build_id uuid not null references public.admin_suite_personal_builds(id) on delete cascade,
  member_id bigint not null references public.members(id) on delete cascade,
  platform text not null check (platform in ('BDS', 'REALMS')),
  downloaded_at timestamptz not null default now()
);
create index if not exists idx_admin_suite_build_download_events_build
  on public.admin_suite_personal_build_download_events (build_id, downloaded_at desc);
alter table public.admin_suite_personal_build_download_events enable row level security;
revoke all on public.admin_suite_personal_build_download_events from anon, authenticated;
grant all on public.admin_suite_personal_build_download_events to service_role;

create or replace function public.increment_release_download_counter(p_release_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.releases
  set downloads = coalesce(downloads, 0) + 1
  where id = p_release_id;
  if not found then
    raise exception 'Release not found: %', p_release_id;
  end if;
end;
$$;
revoke all on function public.increment_release_download_counter(bigint) from public, anon, authenticated;
grant execute on function public.increment_release_download_counter(bigint) to service_role;

create or replace function public.get_admin_suite_personal_download_totals()
returns table (release_id bigint, total_downloads bigint)
language sql
security definer
set search_path = public
as $$
  select b.release_id, count(e.id)::bigint
  from public.admin_suite_personal_builds b
  left join public.admin_suite_personal_build_download_events e on e.build_id = b.id
  where b.release_id is not null
  group by b.release_id;
$$;
revoke all on function public.get_admin_suite_personal_download_totals() from public, anon, authenticated;
grant execute on function public.get_admin_suite_personal_download_totals() to service_role;
