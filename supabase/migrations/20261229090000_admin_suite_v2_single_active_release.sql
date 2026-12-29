-- Enforce the Admin Suite v2 rule at database level:
-- only one source revision can be active across all semantic release versions.
create unique index if not exists uq_admin_suite_v2_sources_single_current
  on public.admin_suite_v2_sources (is_current)
  where is_current = true;
