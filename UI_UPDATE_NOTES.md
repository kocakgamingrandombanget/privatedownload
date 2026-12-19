# Heraclaus Studio UI Update

This update contains presentation and navigation improvements only. No database schema or data migration is required.

## What changed

- Added a Home / Beranda shortcut to both the member and admin dashboard sidebars. It links to `index.html` and does not call logout or clear local authentication data.
- Updated the public addon catalog search and filter panel with a clearer search field, category selector, availability filters, sort control, result count, clear-search action, and reset-filters action. Catalog search checks the English and Indonesian product text fields.
- Updated the global changelog with search and filters for product, category, Minecraft version, date range, and date order. Filter options are generated from the release records already returned by the existing API.
- Kept the existing bilingual language preference and existing Supabase/API integration.

## Installation

Replace the website files with the contents of this archive and deploy the site as usual. No SQL Editor query and no new Supabase migration are needed for this UI-only update. The existing database, releases, vouchers, and persistent-login records are unchanged.
