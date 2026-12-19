# Statistics and portfolio correction

- Admin Suite download totals reuse the existing `public.releases.downloads` rows for `addon_id = 'heraclaus-suite'`. No second Admin Suite counter or new download table is created.
- The global headline starts from the 140,000 CurseForge baseline, then adds actual Admin Suite release downloads and existing download counts from other addons.
- Download tracking uses addon ID and release ID so two products with the same version label cannot increment each other's counters.
- The two portfolio showcase entries from the earlier version (Nexus Store Dashboard and Aetheria SMP Website) are restored as normal editable `portfolio_items` records. No frontend fallback array is added.
- Portfolio tags are now serialized as JSON arrays consistently when creating or editing a portfolio record.
- Visitor analytics use a 30-day line chart and country flag images.
- Country codes are resolved at the Cloudflare Worker edge via `request.cf.country`; no browser locale/timezone guessing is used. The dashboard does not display an `Unknown` country row.
- Existing unresolved visits still count toward total visits and the line graph. Their country cannot be recovered without the original IP data, so they are not falsely assigned.
- Configure the Worker as described in `CLOUDFLARE_VISITOR_GEO_SETUP.md`.

Run `supabase/migrations/20261219_restore_portfolio_downloads_geo_trend.sql` once after the previous account/visitor migration.
