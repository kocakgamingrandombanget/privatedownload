-- Minecraft Bedrock now uses year-based two-part Stable versions such as 26.71.
-- Keep support for legacy three-part versions such as 1.21.90.
-- Script API Beta package tags carry the matching Bedrock Stable target.
alter table public.admin_suite_v2_sources
  drop constraint if exists admin_suite_v2_sources_target_minecraft_version_format;

alter table public.admin_suite_v2_sources
  add constraint admin_suite_v2_sources_target_minecraft_version_format
  check (
    target_minecraft_version is null
    or target_minecraft_version ~ '^[0-9]+[.][0-9]+([.][0-9]+)?$'
  );
