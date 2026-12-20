# Heraclaus Studio — Data Integrity & Unified Statistics

## What changed

- Public catalog counters now use one formula for every addon: `addons.downloads_count + SUM(releases.downloads)` for that addon's visible release history.
- The global download metric now uses the sum of those same visible catalog counters plus the existing 140,000 external baseline. It no longer has a special Admin Suite-only release aggregation path.
- `get_stats.activeUsers` and `get_visitor_stats.totalMembers` now use the same database function and count one approved account per normalized email. Blank email rows remain separate by member ID.
- Member statistics return the newest approved row for each normalized email, so duplicate account rows do not inflate the public member count/list.
- New duplicate member emails, repeated gamertags, duplicate English/Indonesian addon names, and duplicate release version names within the same addon are blocked at database level. Advisory transaction locks protect concurrent writes.
- Release totals are aggregated inside PostgreSQL, rather than fetching every release row through the REST API, so large release histories cannot be cut off by the API row limit.
- Existing duplicates are NOT auto-deleted or merged. The admin Store Orders tab now has **Check Data Integrity**, which lists duplicate groups and record IDs for manual review.
- Release download counters and each member's download history now increment together in one Postgres transaction.
- Free-addon claims and their catalog counter increments now happen atomically; concurrent claims do not double-count, and a claim cannot bypass the FREE/PAID product type by using a zero price in one currency.
- Order approval, Library entitlement upsert, and product counter increments now run in one locked database transaction. Repeated or concurrent approval requests do not increment counters twice.
- Release downloads are looked up by exact release ID when available. If a legacy request by version name is ambiguous, the API returns a clear error instead of silently skipping a counter.

## Required deployment

1. Run `supabase/migrations/20261220_data_integrity_and_unified_stats.sql` in Supabase SQL Editor.
2. Deploy the updated `supabase/functions/api/index.ts` Edge Function `api`.
3. Publish the updated `index.html` and `client.html` website files.
4. Open Admin Client Portal → Store Orders → **Check Data Integrity**. Review the listed duplicate groups and resolve old duplicate rows manually after checking their order, release, Library, and member references.

## Important data-safety note

This migration does not delete, merge, reassign, or rewrite existing member, product, order, release, voucher, or Library records. Existing duplicate rows are reported, and new duplicate writes are blocked. Review duplicate groups before merging/deleting anything because other tables can refer to their IDs.

## Counter definition

For each visible catalog product:

`product_downloads = addon_claim_purchase_counter + sum_of_release_download_counters`

For the public global figure:

`global_downloads = 140000 + sum(product_downloads for all visible catalog products)`

The 140,000 baseline is retained from the existing site configuration.
