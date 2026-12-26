-- Store the exact Minecraft Bedrock target and stable Script API versions used for each personal package.
alter table public.admin_suite_personal_builds
  add column if not exists target_minecraft_version text,
  add column if not exists script_server_version text,
  add column if not exists script_server_ui_version text,
  add column if not exists compatibility_verified_at timestamptz,
  add column if not exists compatibility_source_url text;

create index if not exists idx_admin_suite_personal_builds_target_minecraft
  on public.admin_suite_personal_builds (target_minecraft_version)
  where target_minecraft_version is not null;
