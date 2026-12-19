# Admin Suite Product Details

Added a dedicated Admin Suite **Product Details** page to the admin dashboard.

## What it does
- Loads the existing `addons` row with ID `heraclaus-suite`.
- Allows the admin to edit the product Summary in English and Indonesian.
- Allows the admin to edit the product Description in English and Indonesian using the existing rich-text editor.
- Saves only `subtitle`, `subtitle_en`, `subtitle_id`, `description`, `description_en`, `description_id`, and `updated_at` on the existing product row.
- Keeps the product's title, ID, slug, release history, version, thumbnail, pricing, ownership, and download links unchanged.

## Deployment
- No SQL migration is required. The bilingual summary and description columns already exist in `public.addons`.
- Deploy the updated Supabase Edge Function `api`.
- Upload the updated website files.

The new API action is `admin_update_suite_product` and requires a valid admin login. Description HTML is sanitized by the existing backend rich-text sanitizer.
