alter table public.releases
  add column if not exists discord_announcement_status text null
    check (discord_announcement_status in ('sent', 'failed')),
  add column if not exists discord_announcement_error text null,
  add column if not exists discord_announcement_sent_at timestamptz null;
