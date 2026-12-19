-- Restore the two existing portfolio showcase entries and add a 30-day visitor trend series.
-- This migration does not create, reset, or replace any download counter.
-- Admin Suite download totals continue to use public.releases.downloads.

create index if not exists idx_visitor_logs_date_country
  on public.visitor_logs (visit_date desc, country_code);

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
        select upper(btrim(country_code)) as country_code, count(*)::bigint as visit_count
        from public.visitor_logs
        where upper(btrim(coalesce(country_code, ''))) ~ '^[A-Z]{2}$'
          and upper(btrim(country_code)) not in ('ZZ', 'XX', 'A1', 'A2', 'T1')
        group by upper(btrim(country_code))
      ) country_totals
    ), '[]'::jsonb),
    'dailyVisits', coalesce((
      select jsonb_agg(
        jsonb_build_object('date', to_char(days.day_start, 'YYYY-MM-DD'), 'count', coalesce(visits.visit_count, 0))
        order by days.day_start
      )
      from generate_series(current_date - 29, current_date, interval '1 day') as days(day_start)
      left join (
        select visit_date, count(*)::bigint as visit_count
        from public.visitor_logs
        where visit_date >= current_date - 29 and visit_date <= current_date
        group by visit_date
      ) visits on visits.visit_date = days.day_start::date
    ), '[]'::jsonb),
    'countryCoverage', 'cloudflare-edge-geolocation'
  );
$$;

revoke all on function public.get_visitor_stats() from public, anon, authenticated;
grant execute on function public.get_visitor_stats() to service_role;

-- These are the two portfolio cards available in the previous site version.
-- Restore them as editable database records (not client-side fallback data).
insert into public.portfolio_items
  (id, category, image, link, title_en, title_id, desc_en, desc_id, tags)
values
  (
    'legacy-portfolio-nexus-store-dashboard', 'webapp',
    'https://images.unsplash.com/photo-1555421689-d68471e189f2?q=80&w=2070&auto=format&fit=crop', '#',
    'Nexus Store Dashboard', 'Dashboard Toko Nexus',
    'Dynamic e-commerce dashboard with user authentication, analytics, and real-time database.',
    'Dashboard toko dinamis dengan sistem login, analitik, dan database real-time.',
    '["Web App", "Auth", "Google DB"]'::jsonb
  ),
  (
    'legacy-portfolio-aetheria-smp-website', 'landingpage',
    'https://images.unsplash.com/photo-1551288049-bebda4e38f71?q=80&w=2070&auto=format&fit=crop', '#',
    'Aetheria SMP Website', 'Website Aetheria SMP',
    'A dark-themed scrollable landing page with interactive animations for a Minecraft server.',
    'Landing page tema gelap dengan animasi gulir interaktif untuk server Minecraft.',
    '["HTML/CSS", "JS Animations", "Responsive"]'::jsonb
  )
on conflict (id) do update set
  category = excluded.category,
  image = excluded.image,
  link = excluded.link,
  title_en = excluded.title_en,
  title_id = excluded.title_id,
  desc_en = excluded.desc_en,
  desc_id = excluded.desc_id,
  tags = excluded.tags;
