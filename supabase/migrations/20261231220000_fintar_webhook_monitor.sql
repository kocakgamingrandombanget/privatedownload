-- Fintar webhook health monitoring. Diagnostic only:
-- it never calls Fintar's transaction API, marks a payment paid, or approves an order.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create table if not exists public.fintar_webhook_monitor_alerts (
  order_id text primary key references public.addon_orders(id) on delete cascade,
  alert_code text not null check (alert_code in ('WEBHOOK_NOT_RECEIVED','PAYMENT_PAID_NOT_APPLIED')),
  first_detected_at timestamptz not null default now(),
  last_detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  details jsonb not null default '{}'::jsonb
);

create index if not exists idx_fintar_webhook_monitor_alerts_open
  on public.fintar_webhook_monitor_alerts(first_detected_at desc)
  where resolved_at is null;

alter table public.fintar_webhook_monitor_alerts enable row level security;
revoke all on public.fintar_webhook_monitor_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.fintar_webhook_monitor_alerts to service_role;

create or replace function public.refresh_fintar_webhook_monitor()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changed integer := 0;
  v_rows integer := 0;
begin
  -- A signed payment.paid event was durably recorded but the order isn't succeeded.
  insert into public.fintar_webhook_monitor_alerts (
    order_id, alert_code, first_detected_at, last_detected_at, resolved_at, details
  )
  select
    o.id,
    'PAYMENT_PAID_NOT_APPLIED',
    now(),
    now(),
    null,
    jsonb_build_object(
      'payment_request_id', o.fintar_payment_request_id,
      'livemode', true,
      'fintar_status', o.fintar_status
    )
  from public.addon_orders o
  where lower(coalesce(o.payment_provider, '')) = 'fintar'
    and o.fintar_livemode is true
    and lower(coalesce(o.fintar_status, '')) <> 'succeeded'
    and exists (
      select 1
      from public.fintar_webhook_events e
      where e.external_id = o.id
        and e.payment_request_id = o.fintar_payment_request_id
        and e.livemode is true
        and e.event_type = 'payment.paid'
    )
  on conflict (order_id) do update
    set alert_code = excluded.alert_code,
        last_detected_at = now(),
        resolved_at = null,
        details = excluded.details;
  get diagnostics v_rows = row_count;
  v_changed := v_changed + v_rows;

  -- A Live checkout passed expiry, but no Fintar webhook event was recorded.
  -- This is a warning only; it is not evidence that the buyer paid.
  insert into public.fintar_webhook_monitor_alerts (
    order_id, alert_code, first_detected_at, last_detected_at, resolved_at, details
  )
  select
    o.id,
    'WEBHOOK_NOT_RECEIVED',
    now(),
    now(),
    null,
    jsonb_build_object(
      'payment_request_id', o.fintar_payment_request_id,
      'livemode', true,
      'fintar_status', o.fintar_status,
      'expires_at', o.fintar_expires_at
    )
  from public.addon_orders o
  where lower(coalesce(o.payment_provider, '')) = 'fintar'
    and o.fintar_livemode is true
    and upper(coalesce(o.status, '')) = 'PENDING'
    and lower(coalesce(o.fintar_status, 'pending')) in ('pending','expired','failed')
    and o.fintar_payment_request_id is not null
    and o.unpaid_order_cleared_at is null
    and coalesce(o.fintar_expires_at, o.created_at + interval '15 minutes') < now() - interval '10 minutes'
    and not exists (
      select 1
      from public.fintar_webhook_events e
      where e.external_id = o.id
        and e.payment_request_id = o.fintar_payment_request_id
        and e.livemode is true
        and e.event_type in ('payment.paid','payment.expired','payment.failed')
    )
  on conflict (order_id) do update
    set alert_code = case
          when public.fintar_webhook_monitor_alerts.alert_code = 'PAYMENT_PAID_NOT_APPLIED'
            then public.fintar_webhook_monitor_alerts.alert_code
          else excluded.alert_code
        end,
        last_detected_at = now(),
        resolved_at = null,
        details = excluded.details;
  get diagnostics v_rows = row_count;
  v_changed := v_changed + v_rows;

  -- Resolve notices after a webhook arrives, a payment is confirmed, or the order is closed.
  update public.fintar_webhook_monitor_alerts a
  set resolved_at = coalesce(a.resolved_at, now()),
      last_detected_at = now()
  from public.addon_orders o
  where o.id = a.order_id
    and a.resolved_at is null
    and (
      (
        a.alert_code = 'WEBHOOK_NOT_RECEIVED'
        and (
          lower(coalesce(o.fintar_status, '')) = 'succeeded'
          or o.unpaid_order_cleared_at is not null
          or upper(coalesce(o.status, '')) in ('APPROVED','REJECTED','CANCELLED')
          or exists (
            select 1
            from public.fintar_webhook_events e
            where e.external_id = o.id
              and e.payment_request_id = o.fintar_payment_request_id
              and e.livemode is true
              and e.event_type in ('payment.paid','payment.expired','payment.failed')
          )
        )
      )
      or (
        a.alert_code = 'PAYMENT_PAID_NOT_APPLIED'
        and lower(coalesce(o.fintar_status, '')) = 'succeeded'
      )
    );
  get diagnostics v_rows = row_count;
  v_changed := v_changed + v_rows;

  return v_changed;
end;
$$;

revoke all on function public.refresh_fintar_webhook_monitor() from public, anon, authenticated;
grant execute on function public.refresh_fintar_webhook_monitor() to service_role;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'fintar-webhook-monitor'
  limit 1;
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  perform cron.schedule(
    'fintar-webhook-monitor',
    '*/5 * * * *',
    'select public.refresh_fintar_webhook_monitor();'
  );
end;
$$;

select public.refresh_fintar_webhook_monitor();
