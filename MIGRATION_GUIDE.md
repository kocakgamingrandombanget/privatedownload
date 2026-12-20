# Panduan Migrasi Heraclaus Digital ke Supabase (Gratis + Terhubung GitHub)

Seluruh frontend (`index.html`, `client.html`, `admin-docs.html`, `docs.html`, `changelog.html`, `payment.html`, `portfolio.html`) sudah dirombak agar terhubung ke satu file konfigurasi **`config.js`** dan backend **Supabase Edge Function (`supabase/functions/api/index.ts`)** sebagai pengganti penuh Google Apps Script + Google Sheets + Google Drive.

## Apa yang Berubah?

| Lama (Google Apps Script) | Baru (Supabase Free Tier) |
| :--- | :--- |
| Google Sheets (`Sheet1`, `Releases`, `HERA_GOOGLE_LINKS`) | **PostgreSQL Database** (`supabase/schema.sql`) |
| Script Properties (`GLOBAL_CHAT`, `DOCS_DATA`, `PORTFOLIO_DATA`, `SUBSCRIBERS`, dll.) | Tabel relasional PostgreSQL + `app_settings` |
| Google Drive (`DriveApp`) untuk bukti bayar | **Supabase Storage** bucket privat `receipts` (maks. 3 MB) |
| Login sementara per tab (berakhir setelah 6 jam) | Kredensial login persisten di PostgreSQL; diverifikasi ulang ke database saat halaman dibuka |
| Email transaksi untuk persetujuan pembayaran & aktivasi akun | **Resend API**; email rilis, pembaruan, dan pengumuman dinonaktifkan sementara |
| RSA-SHA256 `HERA2.*` via `Utilities` | Web Crypto API bawaan Deno (`crypto.subtle`) |
| URL `script.google.com` di-hardcode di 7 file | Terpusat di **`config.js`** |
| `admin-docs.html` & `portfolio.html` masih kirim password mentah | Menggunakan kredensial login yang divalidasi melalui **Supabase API** |


## Pembaruan: Login Database Persisten (Tanpa Mode Sesi)

Login member dan admin sekarang tetap aktif setelah tab ditutup, browser ditutup, atau halaman dibuka kembali. Tidak ada pilihan “mode sesi” dan tidak ada batas waktu otomatis 6 jam. Browser hanya menyimpan kredensial login; Supabase tetap memutuskan apakah akun boleh masuk dengan memeriksa data database setiap kali portal dibuka dan pada setiap aksi yang dilindungi.

Login otomatis dibatalkan ketika akun member dihapus, statusnya tidak lagi `APPROVED`, password diganti, atau kredensial admin dicabut. Tombol Logout tetap menghapus kredensial dari browser dan database. Bila Supabase sedang tidak dapat dihubungi, dashboard tidak dibuka tanpa verifikasi dan kredensial lokal tetap disimpan agar bisa dicoba lagi setelah koneksi pulih.

Untuk database yang sudah berjalan:
1. Jalankan `supabase/migrations/20261219_persistent_database_login.sql` satu kali di **Supabase Dashboard → SQL Editor**. Migrasi hanya mempertahankan login lama yang belum kedaluwarsa; kredensial lama yang sudah kedaluwarsa dihapus agar tidak aktif kembali.
2. Deploy ulang Supabase Edge Function `api`.
3. Upload versi website terbaru.

Database baru cukup memakai `supabase/schema.sql` versi terbaru. Login Google (bila masih diaktifkan) tetap merupakan opsi identitas terpisah; backend aplikasi tetap menggunakan Supabase Database dan Edge Function, bukan Google Apps Script.

---

## Langkah 1: Buat Project Supabase Gratis
1. Daftar/login di [supabase.com](https://supabase.com) lalu klik **New Project**.
2. Pilih region terdekat (mis. **Singapore / Southeast Asia**).
3. Buka **SQL Editor** → **New query** → copy-paste seluruh isi **`supabase/schema.sql`** → klik **Run**.
4. Buka **Project Settings → API**, catat **Project URL** (contoh: `https://xyz123.supabase.co`).

---

## Langkah 2: Impor Data Lama dari Google Sheets (Opsional)
1. Buka Google Apps Script lama kamu.
2. Tempel isi **`migration/export_sheets_to_sql.gs`**, lalu jalankan fungsi **`exportAllToSupabaseSQL`**.
3. Buka Google Drive → download file **`heradigital_supabase_import.sql`**.
4. Paste isinya ke **Supabase Dashboard → SQL Editor → Run**.
   - Password plaintext member lama tetap bisa dipakai login pertama kali, lalu otomatis di-hash (`sha256:salt:hash`).
   - Bukti bayar lama yang berupa URL Google Drive tetap tersimpan sebagai arsip; upload bukti baru otomatis masuk ke bucket privat `receipts`.

---

## Langkah 3: Isi Secrets di Supabase
Buka **Supabase Dashboard → Edge Functions → Secrets** (atau via CLI `supabase secrets set ...`), lalu tambahkan:

| Nama Secret | Keterangan |
| :--- | :--- |
| `ADMIN_PASSWORD` | Password admin awal (**minimal 16 karakter**) sebelum Owner Google binding |
| `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64` | Private key RSA PKCS#8 (Base64) yang sama seperti sebelumnya agar lisensi `HERA2.*` tetap valid |
| `GOOGLE_WEB_CLIENT_ID` | Client ID OAuth Google (`577180714230-...apps.googleusercontent.com`) |
| `DISCORD_WEBHOOK` | URL webhook Discord untuk notifikasi checkout baru |
| `DISCORD_WEBHOOK_UPDATE` | URL webhook Discord untuk rilis/pengumuman/versi gratis |
| `DISCORD_WEBHOOK_CHAT` | URL webhook Discord untuk Global Chat |
| `RESEND_API_KEY` | API Key dari [resend.com](https://resend.com), khusus email persetujuan pembayaran dan aktivasi akun |
| `RESEND_FROM` | Alamat pengirim terverifikasi (contoh: `Heraclaus Digital <noreply@heradigital.my.id>`) |
| `ALLOWED_ORIGINS` | Default: `https://heradigital.my.id,https://www.heradigital.my.id` |

> **Catatan:** `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` otomatis tersedia di Edge Functions, tidak perlu diisi manual.

---

## Langkah 4: Hubungkan GitHub ke Supabase (Auto-Deploy)
1. Edit file **`config.js`**, ganti `https://YOUR_PROJECT_REF.supabase.co` dengan **Project URL** Supabase kamu.
2. Di repo GitHub kamu, buka **Settings → Secrets and variables → Actions → New repository secret**:
   - `SUPABASE_PROJECT_REF`: kode ref project Supabase (bagian sebelum `.supabase.co`, contoh `xyz123`).
   - `SUPABASE_ACCESS_TOKEN`: buat Personal Access Token di [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens).
3. Push semua file hasil migrasi ke branch `main`.
4. Workflow **`.github/workflows/supabase-deploy.yml`** akan otomatis men-deploy Edge Function `api` ke Supabase!

Alternatif deploy manual dari terminal (jika tidak pakai Actions):
```bash
npx supabase login
npx supabase functions deploy api --project-ref YOUR_PROJECT_REF --no-verify-jwt
```

---

## Langkah 5: Verifikasi Cepat
1. Buka di browser: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/api?action=health`
   - Harus mengembalikan `{"status":"success","service":"heradigital-supabase-api"}`.
2. Buka `https://heradigital.my.id` dan cek:
   - Statistik member & versi gratis termuat normal.
   - Login ke `client.html`, `admin-docs.html`, dan `portfolio.html`.
   - Tes form checkout di `payment.html` → pastikan bukti muncul di **Supabase Storage → receipts**.

## Catatan Keamanan Penting
- Setelah Owner Google Account selesai di-binding di dashboard admin `client.html`, login admin berbasis password otomatis dinonaktifkan (termasuk untuk keamanan jangka panjang).
- Jika sebelumnya kamu menyimpan `script.txt` di repo publik GitHub, hapus file lama tersebut dan putar (*rotate*) webhook Discord atau password admin yang sempat terekspos.

---

## Langkah 6: Aktifkan Library & Changelog Universal (Database yang Sudah Berjalan)

Jika project Supabase kamu sudah memakai versi website sebelumnya, jalankan **hanya sekali** file berikut melalui **Supabase Dashboard → SQL Editor → New query**:

`supabase/migrations/20261219_universal_addon_releases.sql`

Migrasi ini:
- Menambahkan field nama, ringkasan, dan deskripsi addon dalam English dan Bahasa Indonesia.
- Menghubungkan setiap riwayat rilis ke `addon_id` pada produk Library yang sudah ada.
- Menghubungkan seluruh riwayat lama ke produk `heraclaus-suite` (Admin Suite) tanpa membuat produk duplikat.
- Menambahkan kolom link unduhan Realms dan BDS yang masing-masing opsional.
- Menormalkan kategori lama ke kategori Minecraft Bedrock yang baru.
- Menambahkan deskripsi voucher bilingual.

Setelah SQL berhasil dijalankan, deploy ulang Edge Function `api` dan upload/publish file website terbaru. Jangan menghapus baris produk `heraclaus-suite` dari tabel `addons`; baris tersebut adalah produk Library Admin Suite yang dipakai oleh panel rilis khusus.

### Alur rilis yang baru
- **Addon biasa:** buat produknya di `Addon Catalog`, lalu terbitkan versi melalui tab `Addon Releases`.
- **Admin Suite:** gunakan form rilis Admin Suite yang lama/khusus. Form ini menambahkan riwayat ke produk Library `heraclaus-suite` yang sudah ada.
- **Download:** setiap kartu Library menyediakan `Changelog` dan `Download`. Tombol Download membuka pemilih riwayat versi dan hanya menampilkan kanal Realms/BDS yang memiliki URL.
- **Bahasa:** seluruh konten teks buatan admin di form produk, catatan rilis, Admin Suite, voucher, dan pengumuman memiliki input English serta Bahasa Indonesia yang terpisah.


## Voucher IDR + USD (single code)

The earlier migration `20261219_voucher_currency_and_live_promos.sql` adds the first currency-aware voucher fields and live promo bar. Keep it in the project history; do not delete it. For this updated form, run only the new migration `supabase/migrations/20261219_dual_currency_vouchers.sql` if the earlier voucher migration has already been applied.

- Each voucher has **one code and one database record**.
- The admin form has separate IDR and USD sections, each with its own discount value and minimum purchase. Discount type, description, usage limit, expiry date, and active status belong to the shared voucher code.
- Enter `0` as a discount value to disable that currency for the voucher. No exchange rate is guessed or calculated.
- Existing percentage vouchers are copied to both currencies because the percentage is currency-neutral. Existing fixed-amount vouchers are retained only in their original currency; set the other currency value manually if you want the same code to work there.
- The public index shows both configured currency discounts under the same voucher code, and checkout validates the correct currency-specific settings.
- Checkout still requires every selected addon to have a price in the selected currency. The payment channel must support that currency.

The migration is safe to rerun and retains legacy columns for compatibility. Deploy the updated website and Supabase Edge Function `api` after applying it.

## Member profiles and thumbnails for all addons (19 December 2026)

Run this migration once on the existing Supabase database:

`supabase/migrations/20261219_member_profiles_and_all_addon_thumbnails.sql`

It adds member profile fields (`full_name`, `display_name`, `country`, `bio`, and `profile_photo_path`), the `thumbnail_url` field for release records, and two public-read Storage buckets: `member-avatars` and `addon-thumbnails`. The website sends image data to the Supabase Edge Function; uploads are performed server-side with the service-role key. The browser is not granted direct Storage upload access. PNG/JPG/WEBP uploads are limited to 2 MB.

The same thumbnail flow is available on regular addon product forms, regular addon release forms, and the separate Admin Suite publish/edit forms. Each form accepts either an uploaded image or an HTTP/HTTPS image URL; when both are provided, the uploaded image takes priority. Release images appear in changelog/release history. The latest published thumbnail also updates the matching existing Library product card. Admin Suite remains connected to the existing `heraclaus-suite` product; no duplicate product is created.

After the migration, deploy the updated `supabase/functions/api` Edge Function and publish the updated static website. No other previously applied migration needs to be rerun.

## Rich Text Descriptions & Addon Detail Popup

The addon creation/edit form now keeps **Short Summary** (`subtitle_en` / `subtitle_id`) separate from **Full Description** (`description_en` / `description_id`). Full descriptions and bilingual release-note fields use the built-in rich-text editor. It supports headings, bold/italic/underline, lists, quotes, code blocks, text alignment, text color, links, images by direct URL, tables, preview, and HTML source mode.

The public catalog opens a detail popup when any non-action area of an addon card is clicked. The popup shows the localized short summary and full rich description in separate sections, along with category, price, version, Minecraft compatibility, tags, and the relevant Claim/Buy action. Card buttons such as Claim, Buy, Cart, and Library continue to perform their own actions rather than opening the popup. Pressing Escape closes the detail popup.

HTML is sanitized on the Supabase Edge Function before it is stored and sanitized again before it is rendered in the browser. Scripts, event-handler attributes, embedded frames, and unsafe URL schemes are not allowed. Existing plain-text descriptions and changelog notes remain supported and display as formatted paragraphs/lists.

**No new SQL migration is required** for this update because the existing bilingual summary, description, and release-note columns can store HTML. Publish the updated static website and deploy the updated `supabase/functions/api` Edge Function so server-side sanitization is active.


## Free/Licensed Accounts, Global Visitor Statistics & Removal of Demo Records

Run `supabase/migrations/20261219_account_management_global_visitor_stats.sql` one time after the earlier migrations. It changes the default tier for new accounts to `FREE`, changes unknown country default to `ZZ`, creates a server-only all-record visitor aggregation function, and hides only known original seeded demo addon records. It preserves member records, purchased items, releases, and the existing `heraclaus-suite` product.

After running it, deploy the updated `supabase/functions/api` Edge Function and upload the website files. No saved SQL Editor queries need to be retained once the migration files are safely stored in the project; do not delete rows from Supabase migration history.

## Admin Suite Downloads, Portfolio Restoration & Visitor Flags

For this correction, apply only `supabase/migrations/20261219_restore_portfolio_downloads_geo_trend.sql` once after the account/visitor migration. It restores the two portfolio showcase records from the earlier site version and expands the existing `get_visitor_stats()` result with a 30-day daily series. It does not add a new download counter or reset existing counters.

The public download headline uses the 140,000 CurseForge baseline, adds the current existing `addons.downloads_count` counters (including Admin Suite claim/purchase counts), and adds Admin Suite's existing per-release `releases.downloads` values. The release history still increments the corresponding existing release row by `addon_id` and release ID.

The visitor chart is a line chart and the country list uses flag images. For accurate international country attribution, deploy the Cloudflare Worker in `cloudflare/visitor-geo/`:

```bash
cd cloudflare/visitor-geo
npx wrangler login
npx wrangler deploy
npx wrangler secret put VISITOR_GEO_PROXY_SECRET
```

Set the same secret for Supabase and redeploy the API:

```bash
supabase secrets set VISITOR_GEO_PROXY_SECRET='THE_SAME_RANDOM_SECRET'
supabase functions deploy api
```

Copy the `workers.dev` URL printed by Wrangler, add `/api/visitor-track`, and place the full URL in `config.js` as `VISITOR_GEO_URL`. Example:

```js
VISITOR_GEO_URL: "https://heraclaus-visitor-geo.<YOUR_ACCOUNT_SUBDOMAIN>.workers.dev/api/visitor-track",
```

This works without moving the static website's DNS zone to Cloudflare. Cloudflare Worker reads the visitor's country from its edge request metadata; it does not infer the country from browser language/timezone. The UI never renders an `Unknown` country row. Previous visits with no verified country remain in total visits and the line chart, but cannot be assigned to a country retroactively because the previous tracker did not keep IP addresses.

Deploy the updated static website and Edge Function after configuring the Worker. The migration itself does not change account/login/payment tables.

## 2026-12-19 — Suspended accounts, voucher scopes & member server directory

Apply only if this migration has not already been run:

`supabase/migrations/20261219_suspended_vouchers_member_server_directory.sql`

This migration adds:
- `vouchers.scope_type` (`ALL` / `SPECIFIC`) and `vouchers.addon_ids`; existing vouchers default to `ALL`.
- Server status cache fields on `member_servers` for Bedrock online/offline, player counts, version, MOTD and check timestamps.

Then deploy the updated Supabase Edge Function `api` and upload the website, including the new `servers.html` page. No additional secrets are required. Server status checks use the external mcsrvstat.us Bedrock status endpoint and cache results for five minutes.

## Currency-based checkout routing (2026-12-20)

For the updated checkout rules (IDR → automatic Fintar; USD → PayPal or SociaBuzz), apply `supabase/migrations/20261220_zz_checkout_currency_routing_paypal_sociabuzz.sql` after the existing Fintar and voucher/access-control migrations. Configure the PayPal and SociaBuzz Supabase Edge Function secrets and register PayPal `PAYMENT.CAPTURE.COMPLETED` webhooks at the existing `api` Edge Function URL. Follow `HERACLAUS_CHECKOUT_CURRENCY_ROUTING_SETUP.md` for the full procedure.

---

## Unpaid order cleanup (2026-12-20)

After the manual USD payment receipt migration and checkout routing migrations are installed, run:

`supabase/migrations/20261220_zzzz_unpaid_order_cleanup.sql`

Then deploy `supabase/functions/api/index.ts` and publish `client.html`. See `HERACLAUS_UNPAID_ORDER_CLEANUP.md` for provider-specific cleanup behavior and safety checks.
