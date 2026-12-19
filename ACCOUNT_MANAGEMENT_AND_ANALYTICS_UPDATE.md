# Account, Licensing, Live Data and Visitor Analytics Update

- Free accounts are the default when `account_tier` is empty or missing.
- Admins can grant/revoke the existing Admin Suite license from Account Management.
- Purchasing `heraclaus-suite` is recognized by product ID even if its legacy flag is absent; ordinary addon purchases do not grant Admin Suite.
- Licensed users receive the real `heraclaus-suite` catalog item in Library. No response-only product is fabricated.
- The home carousel always includes the existing `heraclaus-suite` product and uses its `image_url`, matching the Library card thumbnail.
- Catalog and statistics use database values only; unavailable data is shown as unavailable rather than replaced by demo values.
- Indonesian interface displays IDR and English interface displays USD where configured. Historical order currency is preserved.
- Visitor totals count all visits. Missing/untrusted country headers are grouped as `ZZ` (Unknown), not Indonesia. Historical `ID` rows cannot be reclassified without the original visitor IP/country data.
- The migration removes only exact known demo catalog rows and exact starter vouchers; historical order JSON remains intact.

Run `supabase/migrations/20261219_account_management_global_visitor_stats.sql` once before deploying the updated Edge Function.
