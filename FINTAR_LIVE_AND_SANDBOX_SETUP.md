# Heraclaus Studio — Fintar Live + Sandbox setup

## Keamanan dan mode pembayaran

Fintar API key hanya disimpan di Supabase Edge Function Secrets. Jangan taruh `ft_live_...`, `ft_test_...`, atau webhook signing secret di `config.js`, `store-utils.js`, HTML, GitHub repository, atau chat.

Gunakan satu mode aktif untuk checkout baru:

- `FINTAR_ACTIVE_MODE=live` untuk menerima pembayaran sungguhan.
- `FINTAR_ACTIVE_MODE=sandbox` untuk pengujian tanpa uang sungguhan.

Jika variabel tidak dibuat, backend tetap default ke `sandbox` sebagai pilihan aman.

## Supabase Edge Function Secrets

Simpan secret berikut di Supabase Dashboard → Edge Functions → Secrets.

### Untuk mengaktifkan Live

- `FINTAR_ACTIVE_MODE` = `live`
- `FINTAR_LIVE_SECRET_KEY` = API key Fintar yang dimulai `ft_live_`
- `FINTAR_LIVE_WEBHOOK_SECRET` = signing secret dari endpoint webhook Fintar Live

### Untuk mempertahankan Sandbox lama (disarankan)

- `FINTAR_SANDBOX_SECRET_KEY` = API key `ft_test_...`
- `FINTAR_SANDBOX_WEBHOOK_SECRET` = signing secret webhook Sandbox

Nama lama `FINTAR_SECRET_KEY` dan `FINTAR_WEBHOOK_SECRET` masih diterima sebagai fallback Sandbox demi kompatibilitas deployment lama. Jangan gunakan fallback lama untuk menyimpan Live key.

Checkout Fintar baru hanya diaktifkan jika key mode terpilih dan signing secret webhook mode yang sama tersedia. Jika keduanya belum lengkap, tombol Fintar dinonaktifkan di halaman checkout.

### Contoh CLI (ganti placeholder hanya di terminal pribadi)

```bash
supabase secrets set \
  FINTAR_ACTIVE_MODE=live \
  FINTAR_LIVE_SECRET_KEY='ft_live_REPLACE_WITH_YOUR_KEY' \
  FINTAR_LIVE_WEBHOOK_SECRET='REPLACE_WITH_LIVE_WEBHOOK_SIGNING_SECRET' \
  FINTAR_SANDBOX_SECRET_KEY='ft_test_KEEP_YOUR_EXISTING_TEST_KEY' \
  FINTAR_SANDBOX_WEBHOOK_SECRET='KEEP_YOUR_EXISTING_SANDBOX_WEBHOOK_SECRET'
```

Jangan menyalin nilai secret asli ke repository atau membagikannya. Setelah mengubah Secrets, deploy ulang Edge Function `api` agar runtime memakai konfigurasi terbaru.

## Fintar Dashboard — webhook

Buat satu endpoint di mode Live dan satu endpoint di mode Sandbox. Fintar menyediakan endpoint/signing secret terpisah untuk masing-masing mode; keduanya dapat diarahkan ke URL Edge Function yang sama:

```text
https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api
```

Pilih event pembayaran:

- `payment.paid`
- `payment.expired`
- `payment.failed`

Masukkan signing secret Live ke `FINTAR_LIVE_WEBHOOK_SECRET` dan signing secret Sandbox ke `FINTAR_SANDBOX_WEBHOOK_SECRET`. Jangan tertukar. Backend memverifikasi raw body, timestamp signature (toleransi lima menit), dan kecocokan `livemode` terhadap secret dan order.

Fintar mengirim event setidaknya sekali (at-least-once), sehingga event ID dideduplikasi. Event `expired`/`failed` dapat disusul `paid`; jangan menganggap keduanya bukti order final atau menolak order hanya berdasarkan event lama.

## Database migration

Setelah migration Sandbox dan voucher sebelumnya sudah terpasang, jalankan file:

`supabase/migrations/20261220_z_fintar_live_gateway.sql`

Migration ini:

- Mengisi `fintar_livemode=false` untuk order Fintar lama (integrasi sebelumnya hanya Sandbox).
- Memodifikasi RPC order agar menyimpan mode pembayaran sejak awal.
- Membolehkan webhook Live dan Sandbox yang valid, dengan kecocokan mode per order.
- Mempertahankan atomic voucher reservation dan rollback saat pembuatan payment gagal.
- Tidak menghapus order, entitlement, voucher, atau riwayat Sandbox.

Jalankan migration di Supabase SQL Editor, kemudian deploy Edge Function `api`.

## Cara checkout bekerja

1. Frontend meminta `get_checkout_config`; API hanya mengembalikan mode/label/currency dan tidak pernah mengirim API key.
2. Admin/merchant memilih mode aktif melalui `FINTAR_ACTIVE_MODE` pada Secrets. Frontend tidak dapat memaksa `livemode`.
3. Fintar hanya dipakai untuk IDR. USD tetap memakai metode pembayaran manual karena API Fintar meminta nominal Rupiah utuh; tidak ada konversi kurs otomatis.
4. Server menghitung ulang harga reguler/diskon dan voucher, mengirim rincian `order_items`, customer name/email, `external_id`, dan `Idempotency-Key`.
5. Untuk transaksi di atas Rp1.000.000, API menyertakan tanggal pemenuhan hari berikutnya (WIB) dan `delivery_terms_shown=true`; halaman checkout menampilkan tanggal yang sama sebelum pembayaran.
6. Pembeli diarahkan ke `checkout_url`. Redirect kembali ke website bukan bukti lunas.
7. Hanya webhook `payment.paid` dengan signature benar, payment request ID, total, currency, dan mode yang sesuai yang menandai `fintar_status=succeeded`.
8. Admin tetap melakukan ACC untuk memasukkan addon ke Library, sama seperti alur persetujuan sebelumnya.

## Aturan Sandbox dan Live

- Tombol **Hapus Data Uji Sandbox** hanya tersedia/berfungsi untuk order Fintar `livemode=false` yang sudah berhasil dan di-ACC.
- Order Fintar Live tidak dapat dibersihkan dengan reset Sandbox.
- **Cabut Akses Produk** tetap tersedia untuk pembelian berbayar manual, Live, dan Sandbox yang sudah dibayar serta di-ACC; riwayat pembayaran tidak dihapus.
- Data historis Sandbox tetap diberi label Sandbox walaupun mode aktif berubah ke Live.
- Mengubah `FINTAR_ACTIVE_MODE` hanya mengubah checkout baru. Webhook Sandbox lama tetap diverifikasi menggunakan signing secret Sandbox.

## Sebelum mengaktifkan Live

- Pastikan akun Fintar sudah aktif/terverifikasi dan Live key dibuat di Developer dashboard.
- Pastikan webhook Live sudah aktif dan signing secret tersimpan di Supabase.
- Jalankan migration dan deploy Edge Function.
- Buka checkout: label harus menampilkan **Fintar Live**.
- Lakukan order Live bernilai kecil terlebih dahulu. Pastikan `fintar_livemode=true`, `fintar_status=succeeded` setelah webhook, kemudian ACC dan cek Library.
- Jangan menganggap `?status=succeeded` pada URL redirect sebagai konfirmasi pembayaran.

## Troubleshooting

- Tombol Fintar nonaktif: cek `FINTAR_ACTIVE_MODE`, prefix API key yang benar, dan signing secret mode yang sama.
- Webhook 400: cek endpoint/mode dan signing secret, waktu server, serta header `Fintar-Signature-V1`.
- Webhook 403: `livemode` tidak cocok dengan signing secret yang memverifikasi signature.
- Webhook 500: cek Supabase Edge Function Logs dan apakah migration sudah dijalankan.
- Amount mismatch: order_items yang dikirim Fintar harus cocok dengan total IDR setelah harga diskon dan voucher.
