-- Member-personal Admin Suite artifacts. Access is mediated only by the service-role API.
create table if not exists public.admin_suite_personal_builds (
  id uuid primary key,
  member_id bigint not null references public.members(id) on delete cascade,
  gamertag text not null check (char_length(gamertag) between 1 and 32),
  license_token text not null,
  status text not null default 'QUEUED'
    check (status in ('QUEUED', 'BUILDING', 'READY', 'FAILED')),
  bds_storage_path text,
  realms_storage_path text,
  bds_sha256 text,
  realms_sha256 text,
  source_commit text,
  protection_metadata jsonb not null default '{}'::jsonb,
  error_message text,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists idx_admin_suite_personal_builds_member_requested
  on public.admin_suite_personal_builds (member_id, requested_at desc);
create index if not exists idx_admin_suite_personal_builds_status
  on public.admin_suite_personal_builds (status, requested_at);
-- At most one queued/running build per member, including concurrent requests.
create unique index if not exists idx_admin_suite_personal_builds_one_active_member
  on public.admin_suite_personal_builds (member_id)
  where status in ('QUEUED', 'BUILDING');

alter table public.admin_suite_personal_builds enable row level security;
revoke all on public.admin_suite_personal_builds from anon, authenticated;
grant all on public.admin_suite_personal_builds to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admin-suite-personal-builds',
  'admin-suite-personal-builds',
  false,
  52428800,
  array['application/zip']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No anon/authenticated storage policies are created. The Edge Function and
-- GitHub Actions builder use the service-role key; members receive short-lived signed URLs.
