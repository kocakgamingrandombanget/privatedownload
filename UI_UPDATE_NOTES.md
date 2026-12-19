# Heraclaus Studio UI Update

This update contains presentation and navigation improvements only. No database schema or data migration is required.

## What changed

- Added a Home / Beranda shortcut to both the member and admin dashboard sidebars. It links to `index.html` and does not call logout or clear local authentication data.
- Updated the public addon catalog search and filter panel with a clearer search field, category selector, availability filters, sort control, result count, clear-search action, and reset-filters action. Catalog search checks the English and Indonesian product text fields.
- Updated the global changelog with search and filters for product, category, Minecraft version, date range, and date order. Filter options are generated from the release records already returned by the existing API.
- Kept the existing bilingual language preference and existing Supabase/API integration.

## Installation

Replace the website files with the contents of this archive and deploy the site as usual. No SQL Editor query and no new Supabase migration are needed for this UI-only update. The existing database, releases, vouchers, and persistent-login records are unchanged.


## Account synchronization fix
- The public homepage now reads the same `heraclaus_auth` record as the Client Portal and recognizes both `user` and `admin` roles.
- Member navigation shows the gamertag; admin navigation shows an Admin label and shield icon. Both open the existing Client Portal dashboard without logging out.
- An already-open homepage listens for login/logout changes from other tabs and refreshes the navigation and member ownership status.
- The homepage checks the saved token against the Supabase member/admin status endpoint. Explicitly invalid credentials are cleared; temporary network errors do not erase the saved login.
- No database schema change or SQL migration is required.

## Member profile and image thumbnails (19 December 2026)

- Member Portal profile settings now support a profile photo plus full name, display name, country/region, Discord, and bio. The Minecraft gamertag and account email remain read-only.
- Profile photos can be uploaded as PNG/JPG/WEBP up to 2 MB and are stored in Supabase Storage through the Edge Function.
- Thumbnail upload and image URL inputs are available for every regular addon product form and every regular addon release form.
- The dedicated Admin Suite publish/edit forms also support thumbnail upload and image URL. Admin Suite remains a separate form linked to its existing `heraclaus-suite` Library entry.
- Uploaded files take priority when both an uploaded file and URL are supplied. Thumbnails are used in release/changelog views and the latest release thumbnail updates the matching Library product card.
- One new SQL migration is required: `supabase/migrations/20261219_member_profiles_and_all_addon_thumbnails.sql`. Deploy the updated Edge Function after running it.

## Rich-text descriptions and addon detail popup

- Added a CurseForge-style rich-text editor to the bilingual addon full-description fields and bilingual release-note fields, including the separate Admin Suite release form.
- Formatting tools include headings, bold/italic/underline/strikethrough, lists, quote, code, alignment, color, link, image URL, table, horizontal rule, undo/redo, preview, and HTML source mode.
- The public catalog now opens the detail popup when any non-action area of an addon card is clicked. Keyboard users can focus a card and press Enter/Space; Escape closes the popup.
- The detail popup displays the localized short summary (`subtitle_en` / `subtitle_id`) and rich full description (`description_en` / `description_id`) as two distinct sections.
- Claim, Buy, Cart, and Library controls keep their own actions and do not trigger the popup.
- Rich HTML is sanitized on the Edge Function before storage and again in the browser before rendering. Existing plain-text content remains compatible.
- No SQL migration is required. Publish the updated website and deploy the updated Supabase Edge Function `api`.

## Detail popup scrolling, brighter carousel, and clean admin forms (19 December 2026)

- Rebuilt the addon detail popup with a persistent top bar (close control stays visible), a dedicated scrollable content area, and a persistent bottom action bar (Buy/Claim/Cart stays accessible while reading long descriptions).
- The popup scroll position returns to the top whenever a different addon detail is opened. Background page scrolling is locked while the detail popup is open.
- Brightened hero carousel images and reduced the opacity of the dark overlay so uploaded banner artwork remains more visible while keeping text contrast concentrated on the left and bottom.
- After a successful save/publish response, addon product, addon release, Admin Suite release, voucher, and announcement creation forms reset to their default values. The regular addon release selector is cleared instead of retaining the last selected product.
- Release date defaults return to the user's local current date; thumbnail file inputs and previews are cleared; rich-text editor canvases are reset together with their source textareas.
- The edit-release modal is cleared after a successful update. Failed submissions retain the entered data so the admin can correct it.
- No database schema changes or SQL migration are required.

## Admin Suite Product Details (2026-12-19)
- Added a dedicated **Product Details / Detail Produk** tab under the Admin Suite section.
- Added separate English and Indonesian Summary fields.
- Added separate English and Indonesian Full Description rich-text editors.
- The form loads and updates the existing `heraclaus-suite` product row; it does not create a duplicate product.
- Release publishing/editing remains in the separate **Publish Release** form.
- No SQL migration is required; deploy the updated `api` Edge Function and website.
