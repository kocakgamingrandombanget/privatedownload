-- Pin every Admin Suite release to an immutable Git commit.
alter table public.releases
  add column if not exists source_commit text,
  add column if not exists source_tag text,
  add column if not exists source_status text not null default 'NEEDS_PIN',
  add column if not exists source_error text;

-- SHA refs are already immutable identifiers and can be safely adopted.
update public.releases
set source_commit = lower(source_ref),
    source_status = 'READY',
    source_error = null
where addon_id = 'heraclaus-suite'
  and source_commit is null
  and source_ref ~* '^[a-f0-9]{40}$';

-- A branch name such as main is not a historical release source.
update public.releases
set source_status = 'NEEDS_PIN'
where addon_id = 'heraclaus-suite'
  and source_commit is null
  and (source_ref is null or lower(btrim(source_ref)) in ('main', 'master'));

-- Existing tag refs must be pinned before use; the API can resolve a tag once
-- and persist its SHA, while new dashboard uploads create their own commit.
update public.releases
set source_status = 'NEEDS_PIN'
where addon_id = 'heraclaus-suite'
  and source_commit is null
  and source_ref is not null
  and lower(btrim(source_ref)) not in ('main', 'master');

create index if not exists idx_admin_suite_releases_source_status
  on public.releases (addon_id, source_status);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admin-suite-source-uploads',
  'admin-suite-source-uploads',
  false,
  52428800,
  array['application/zip', 'application/x-zip-compressed', 'application/octet-stream']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- The Edge Function issues single-use signed upload/download URLs. No public
-- storage policy is created for this private staging bucket.
