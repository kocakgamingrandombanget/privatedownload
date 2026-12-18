# Panduan Migrasi Heraclaus Digital ke Supabase (Gratis + Terhubung GitHub)

Seluruh frontend (`index.html`, `client.html`, `admin-docs.html`, `docs.html`, `changelog.html`, `payment.html`, `portfolio.html`) sudah dirombak agar terhubung ke satu file konfigurasi **`config.js`** dan backend **Supabase Edge Function (`supabase/functions/api/index.ts`)** sebagai pengganti penuh Google Apps Script + Google Sheets + Google Drive.

## Apa yang Berubah?

| Lama (Google Apps Script) | Baru (Supabase Free Tier) |
| :--- | :--- |
| Google Sheets (`Sheet1`, `Releases`, `HERA_GOOGLE_LINKS`) | **PostgreSQL Database** (`supabase/schema.sql`) |
| Script Properties (`GLOBAL_CHAT`, `DOCS_DATA`, `PORTFOLIO_DATA`, `SUBSCRIBERS`, dll.) | Tabel relasional PostgreSQL + `app_settings` |
| Google Drive (`DriveApp`) untuk bukti bayar | **Supabase Storage** bucket privat `receipts` (maks. 3 MB) |
| `CacheService` (sesi 6 jam mudah hilang) | Tabel `app_sessions` di PostgreSQL |
| `MailApp` untuk email aktivasi & pengumuman | **Resend API** (gratis 3.000 email/bulan) |
| RSA-SHA256 `HERA2.*` via `Utilities` | Web Crypto API bawaan Deno (`crypto.subtle`) |
| URL `script.google.com` di-hardcode di 7 file | Terpusat di **`config.js`** |
| `admin-docs.html` & `portfolio.html` masih kirim password mentah | Diperbaiki agar memakai **`adminToken`** sesi |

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
| `RESEND_API_KEY` | API Key gratis dari [resend.com](https://resend.com) |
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
