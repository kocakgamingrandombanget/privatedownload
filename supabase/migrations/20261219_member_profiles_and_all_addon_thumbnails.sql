-- Member profile data, member photo storage, and thumbnails for all Library products/releases.
-- Run this migration once on the existing Supabase database. Existing rows are preserved.

ALTER TABLE public.members ADD COLUMN IF NOT EXISTS full_name text DEFAULT '';
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS display_name text DEFAULT '';
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS country text DEFAULT '';
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS bio text DEFAULT '';
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS profile_photo_path text DEFAULT '';

UPDATE public.members
SET display_name = gamertag
WHERE COALESCE(BTRIM(display_name), '') = '';

ALTER TABLE public.releases ADD COLUMN IF NOT EXISTS thumbnail_url text DEFAULT '';

-- Member avatars: public read for profile display; uploads/deletes only through Edge Function.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('member-avatars', 'member-avatars', true, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = true, file_size_limit = 2097152, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Product/release thumbnails for all regular addons and the existing Admin Suite product.
-- Uploads are performed only by the authenticated admin Edge Function using service role.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('addon-thumbnails', 'addon-thumbnails', true, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = true, file_size_limit = 2097152, allowed_mime_types = EXCLUDED.allowed_mime_types;
