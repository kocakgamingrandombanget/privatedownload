# Data, Account Tier, Currency & Visitor Update

- Public catalog, checkout, member library, and portfolio now use live Supabase records only. No sample addon or portfolio records are rendered as fallback when the API is empty/unavailable.
- `schema.sql` no longer inserts sample addon catalogue records. Existing database products are not deleted by this update.
- Admin member management now distinguishes Free Account and Licensed Account and can grant/revoke the Admin Suite license. Granting creates a signed HERA2 license; revoking clears the license and removes only automatically granted `LEGACY_SUITE` library rows. Purchased library ownership is preserved. Approval of an Admin Suite purchase upgrades the account only after a valid signed license is created.
- Storefront prices follow the language preference: Indonesian displays IDR; English displays USD. Checkout defaults to the same currency and will not silently switch to the other currency if the selected currency is unavailable. Missing USD product prices are shown as unavailable instead of silently displaying IDR.
- Admin Suite is forced into the first carousel position if the existing `heraclaus-suite` record is present. Its carousel artwork uses the same `image_url` as the Library card, falling back to its own banner only when no product thumbnail exists.
- Visitor IDs are generated client-side and hashed server-side. Stable browser IDs are no longer re-hashed per day, so returning visitors are not counted as new unique visitors every midnight. Country detection accepts edge geolocation metadata/headers and uses `ZZ` (Unknown) when no reliable country is provided; it no longer guesses Indonesia.
- Global visitor statistics are aggregated across the entire `visitor_logs` table by a service-role-only SQL function, rather than a 5,000-row sample. All countries are included in totals. Country attribution still depends on the hosting/proxy forwarding trusted country metadata; visitors without it are included in the `Unknown` group, not dropped.
- The storefront begins with zero counters while data loads; previous static placeholder values (including the sample addon and `140K+` download count) have been removed. Portfolio and store pages remain database-backed and show real empty states if no records exist.

## Deployment

1. Run `supabase/migrations/20261219_account_management_global_visitor_stats.sql` once.
2. Deploy the updated Supabase Edge Function `api`.
3. Upload the updated static website.
4. Check Supabase Edge Function logs and verify country headers are forwarded by the hosting/CDN. Historic rows previously stored as `ID` cannot be reclassified reliably; older unique-visitor hashes were date-scoped and may overstate lifetime uniques. New visits use stable browser IDs. New visits without trusted country metadata will be recorded as `ZZ`. If the Supabase Edge Function endpoint is called directly and your edge provider does not forward country headers, configure a geolocation-aware proxy/CDN to populate country codes accurately; total visits are counted regardless.

No SQL migration deletes real user accounts, licenses, purchases, releases, or current product rows.


## Known seeded examples

The migration marks the five known starter/demo addon records inactive without deleting them. The existing `heraclaus-suite` product is deliberately retained and is not overwritten; it remains the single Admin Suite Library record.

- The original placeholder `free_version` app setting is removed only when it exactly matches the starter value. A hard-coded 1240 Admin Suite demo download count is cleared only if it is still unchanged.
