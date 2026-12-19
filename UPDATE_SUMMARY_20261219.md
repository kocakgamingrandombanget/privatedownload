# Heraclaus Studio — Account, Pricing, Carousel & Visitor Update

## Included

- Admin Suite is automatically placed at the beginning of the homepage carousel whenever the real active `heraclaus-suite` product exists in Supabase. The carousel uses exactly the same `image_url` field as the Library product card; it does not substitute a second/demo image.
- Admin dashboard Member Management separates Free Account and Licensed Account, shows totals and supports filtering. Admins can grant a signed HERA2 Admin Suite license or revoke the license. New accounts default to `FREE`; existing `SUITE` tiers and existing licenses are preserved.
- Approval of an Admin Suite purchase promotes the member to `SUITE` only after a valid HERA2 license has been generated. If signing is not configured, the order approval does not silently create a falsely licensed account.
- Storefront currency follows selected language: Indonesian uses IDR; English uses USD. No exchange-rate conversion is performed. If a product lacks a USD price, the site shows a localized unavailable-price message rather than showing IDR under English.
- Demo catalog fallbacks and hard-coded initial counters have been removed. Storefront and portfolio pages display live database records or a real empty/error state. The migration hides only the five known sample addon IDs and clears the known placeholder setting/counter only if they still match their original sample values.
- Visitor totals and country aggregates include every row in `visitor_logs`, with no 5,000-row sample limit. Missing/unsupported country metadata is recorded as `ZZ` (Unknown), not guessed as Indonesia or dropped. Country names are localized using `Intl.DisplayNames` when supported.
- Persistent browser visitor IDs are hashed consistently across days, so returning visitors are not re-counted as a new unique browser visitor each midnight. The fallback IP-based identity remains day-scoped.

## Deployment

1. Run `supabase/migrations/20261219_account_management_global_visitor_stats.sql` once.
2. Deploy the updated Supabase Edge Function at `supabase/functions/api`.
3. Upload the website files from this archive.
4. Hard-refresh the browser (`Ctrl+F5`).

No migration deletes members, orders, payments, release history, or the existing `heraclaus-suite` product. The five demo addon rows are marked inactive, not deleted.

## Important visitor-location note

All visitors are included in total visit counters. Accurate country labels require the hosting/proxy layer in front of the Supabase Edge Function to forward a trusted country code header (for example, `cf-ipcountry` or `x-vercel-ip-country`) or expose equivalent edge geolocation metadata. The configured API URL calls Supabase directly; if Supabase does not provide a country header in that environment, those visits will show under `Unknown`. Historic rows previously stored as `ID` cannot be reliably reassigned to another country. Historic unique-visitor hashes were day-scoped, so lifetime unique counts may be overstated for old data; new browser IDs are stable across days.

## Notes

- No Resend bulk/release emails are enabled by this update. The existing policy remains transactional email only: account activation and payment approval.
- English/Indonesian preference remains shared across pages. Prices use the selected language's currency display.
- No SQL Editor saved query needs to remain after its migration has been applied and safely stored in the project source.
