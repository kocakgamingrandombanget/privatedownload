-- Heraclaus Studio: Free/Licensed account control + accurate all-country visitor stats
-- Run once after the previous migrations. Existing account_tier values are preserved.

alter table public.members
  alter column account_tier set default 'FREE';

alter table public.visitor_logs
  alter column country_code set default 'ZZ';

create index if not exists idx_visitor_logs_visitor_hash on public.visitor_logs (visitor_hash);

create or replace function public.get_visitor_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'totalVisits', (select count(*) from public.visitor_logs),
    'uniqueVisitors', (select count(distinct visitor_hash) from public.visitor_logs),
    'todayVisits', (select count(*) from public.visitor_logs where visit_date = current_date),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('code', country_code, 'count', visit_count) order by visit_count desc)
      from (
        select upper(coalesce(nullif(btrim(country_code), ''), 'ZZ')) as country_code, count(*)::bigint as visit_count
        from public.visitor_logs
        group by upper(coalesce(nullif(btrim(country_code), ''), 'ZZ'))
      ) country_totals
    ), '[]'::jsonb),
    'countryCoverage', 'all-records'
  );
$$;

revoke all on function public.get_visitor_stats() from public, anon, authenticated;
grant execute on function public.get_visitor_stats() to service_role;

-- Remove only known starter/demo catalog records, not arbitrary real products.
-- Historical order JSON is preserved; catalog-owned references are removed first.
delete from public.releases
where addon_id in (
  select id from public.addons where (id, coalesce(title, '')) in (
    ('hera-essential-hud', 'Hera Minimalist HUD'),
    ('hera-world-backup', 'Hera Region Guard'),
    ('hera-dynamic-torch', 'Hera Soft Glow Pack'),
    ('hera-economy-core', 'Hera Economy & Shop Core'),
    ('hera-quick-waypoints', 'Hera Quick Waypoints')
  )
);
delete from public.member_library
where addon_id in (
  select id from public.addons where (id, coalesce(title, '')) in (
    ('hera-essential-hud', 'Hera Minimalist HUD'),
    ('hera-world-backup', 'Hera Region Guard'),
    ('hera-dynamic-torch', 'Hera Soft Glow Pack'),
    ('hera-economy-core', 'Hera Economy & Shop Core'),
    ('hera-quick-waypoints', 'Hera Quick Waypoints')
  )
);
delete from public.addons
where (id, coalesce(title, '')) in (
  ('hera-essential-hud', 'Hera Minimalist HUD'),
  ('hera-world-backup', 'Hera Region Guard'),
  ('hera-dynamic-torch', 'Hera Soft Glow Pack'),
  ('hera-economy-core', 'Hera Economy & Shop Core'),
  ('hera-quick-waypoints', 'Hera Quick Waypoints')
);

-- Remove only the two exact example vouchers from the starter schema.
delete from public.vouchers
where (code = 'HERA10' and description = 'Diskon 10% untuk semua addon premium')
   or (code = 'WELCOME15K' and description = 'Potongan Rp 15.000 (min. belanja Rp 30.000)');

-- Remove example portfolio entries only if they still have their demo IDs.
delete from public.portfolio_items where id::text in ('dummy-1', 'dummy-2');

-- Remove only the original placeholder free-version setting; leave real admin data untouched.
delete from public.app_settings
where key = 'free_version'
  and value = '{"version":"v1.0","link":"#","special":""}'::jsonb;

-- The starter schema assigned 1,240 as a demo counter. Clear it only if it is still unchanged.
update public.addons
set downloads_count = 0, updated_at = now()
where id = 'heraclaus-suite' and downloads_count = 1240;
