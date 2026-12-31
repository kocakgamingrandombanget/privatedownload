-- Remove the temporary special rebuild mechanism.
-- Archived Admin Suite artifacts remain untouched as history and are ignored by
-- member build eligibility. New packages use the regular build path and get a
-- fresh build row for the same addon version / Minecraft target / platform.

drop function if exists public.queue_admin_suite_v2_manifest_format_rebuild(uuid, bigint, text, text, timestamptz);
drop function if exists public.complete_admin_suite_v2_manifest_format_rebuild(uuid, text, bigint, text, bigint, text, text, jsonb);

drop index if exists public.idx_admin_suite_v2_manifest_rebuild_available;

alter table public.admin_suite_v2_builds
  drop column if exists manifest_format_rebuild_available,
  drop column if exists rebuild_of;
