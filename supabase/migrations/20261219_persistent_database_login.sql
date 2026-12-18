-- Persistent database-backed login for Heraclaus Studio.
-- Login remains active until explicit logout, account revocation/deletion,
-- member suspension, password change, or admin epoch rotation.

alter table public.app_sessions
    alter column expires_at drop not null;

-- Keep only sessions that were still active before this migration.
-- Expired credentials are removed rather than accidentally revived.
delete from public.app_sessions
where expires_at is not null
  and expires_at <= now();

-- Convert all still-valid legacy 6-hour records to persistent records.
update public.app_sessions
set expires_at = null
where expires_at is not null
  and expires_at > now();

create index if not exists idx_sessions_expires_at
    on public.app_sessions (expires_at);
