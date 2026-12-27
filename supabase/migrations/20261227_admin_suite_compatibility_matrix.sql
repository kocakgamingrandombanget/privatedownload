-- Per-release Minecraft compatibility matrix and per-target personal build uniqueness.
-- Existing build rows are retained; rows without a known target remain legacy records.

create table if not exists public.admin_suite_release_compatibility (
  release_id bigint not null references public.releases(id) on delete cascade,
  target_minecraft_version text not null,
  script_server_version text,
  script_server_ui_version text,
  status text not null default 'SCAN_FAILED'
    check (status in ('VERIFIED', 'UNAVAILABLE', 'SCAN_FAILED')),
  source_url text,
  source_commit text,
  verification_details jsonb not null default '{}'::jsonb,
  scanned_at timestamptz not null default now(),
  primary key (release_id, target_minecraft_version)
);

create index if not exists idx_admin_suite_release_compatibility_status
  on public.admin_suite_release_compatibility (release_id, status);

alter table public.admin_suite_release_compatibility enable row level security;
revoke all on public.admin_suite_release_compatibility from anon, authenticated;
grant all on public.admin_suite_release_compatibility to service_role;

-- The prior migration created standalone unique indexes (not table constraints).
drop index if exists public.idx_admin_suite_personal_builds_member_release;
drop index if exists public.idx_admin_suite_personal_builds_member_version;

-- Replace the previous one-build-per-member-and-release uniqueness with
-- one-build-per-member, release, and Minecraft target.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_suite_personal_builds'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) ~* '^UNIQUE \(member_id, release_id\)$'
  loop
    execute format('alter table public.admin_suite_personal_builds drop constraint %I', constraint_row.conname);
  end loop;
end $$;

create unique index if not exists uq_admin_suite_personal_build_member_release_target
  on public.admin_suite_personal_builds (member_id, release_id, target_minecraft_version)
  where release_id is not null and target_minecraft_version is not null;
