-- Fix visitor stats timezone alignment (Asia/Jakarta / WIB) and expose unattributed country count.
-- Safe and idempotent: does not delete or modify existing visitor_logs rows.

create or replace function public.get_visitor_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with tz as (
    select (now() at time zone 'Asia/Jakarta')::date as today_wib
  )
  select jsonb_build_object(
    'totalVisits', (select count(*) from public.visitor_logs),
    'uniqueVisitors', (select count(distinct visitor_hash) from public.visitor_logs),
    'todayVisits', (
      select count(*)
      from public.visitor_logs, tz
      where visit_date = tz.today_wib
    ),
    'unknownCountryVisits', (
      select count(*)
      from public.visitor_logs
      where not (
        upper(btrim(coalesce(country_code, ''))) ~ '^[A-Z]{2}$'
        and upper(btrim(coalesce(country_code, ''))) not in ('ZZ', 'XX', 'A1', 'A2', 'T1')
      )
    ),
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
      from tz, generate_series(tz.today_wib - 29, tz.today_wib, interval '1 day') as days(day_start)
      left join (
        select v.visit_date, count(*)::bigint as visit_count
        from public.visitor_logs v, tz
        where v.visit_date >= tz.today_wib - 29 and v.visit_date <= tz.today_wib
        group by v.visit_date
      ) visits on visits.visit_date = days.day_start::date
    ), '[]'::jsonb),
    'countryCoverage', 'ip-geolocation'
  );
$$;

revoke all on function public.get_visitor_stats() from public, anon, authenticated;
grant execute on function public.get_visitor_stats() to service_role;
