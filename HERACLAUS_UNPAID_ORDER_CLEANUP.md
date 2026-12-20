# Heraclaus Studio — Hapus Order Belum Dibayar

## Fungsi

Panel Admin → Addon Orders sekarang menyediakan tombol **Hapus order belum dibayar** untuk order `PENDING` atau `REJECTED` yang belum memiliki bukti pembayaran.

Setelah dibersihkan:
- order tidak lagi menahan status produk sebagai `Menunggu`;
- produk dapat di-checkout kembali;
- reservasi kuota voucher dikembalikan hanya untuk order yang masih `PENDING`;
- order `REJECTED` tidak mengurangi kuota lagi karena proses penolakan sebelumnya sudah mengembalikannya;
- tidak ada entitlement Library yang disentuh;
- alasan, produk, nominal, provider, dan status asal disimpan di `addon_order_cleanup_logs` sebagai audit minimum.

## Perlakuan tiap provider

### PayPal manual dan SociaBuzz manual

Order dapat dihapus secara fisik dari `addon_orders` apabila:
- status masih `PENDING` atau `REJECTED`;
- belum ada bukti di `receipt_path`;
- status/referensi pembayaran belum terverifikasi;
- bukan order PayPal API lama.

Bukti yang sudah diunggah tidak dihapus otomatis. Order tersebut harus ditinjau admin dahulu.

### Fintar

Sebelum order dengan `payment_request_id` dibersihkan, Edge Function memanggil endpoint resmi `GET /v1/transactions/{id}` menggunakan API key yang cocok dengan mode pada order itu (Sandbox atau Live). Order hanya dapat dibersihkan jika provider mengembalikan status final `expired`, `failed`, atau `canceled` dan ID, external ID, nominal, mata uang, serta `livemode` cocok dengan record lokal.

Order Fintar tidak dihapus secara fisik. Record dipertahankan sebagai tombstone dengan status `CANCELLED` agar webhook yang terlambat/diulang tetap dapat dicocokkan. Record tersebut disembunyikan dari daftar order aktif dan dari riwayat order member. Jika webhook `payment.paid` tiba setelah cleanup, status Fintar akan terlihat sebagai berhasil, tetapi order lokal tetap `CANCELLED` dan akses Library tidak diberikan otomatis; admin perlu rekonsiliasi manual.

Order Fintar yang pembuatan request-nya gagal dan tidak memiliki `payment_request_id` juga dapat dibersihkan.

## Instalasi

1. Buka Supabase → SQL Editor.
2. Jalankan seluruh file `20261220_zzzz_unpaid_order_cleanup.sql`.
3. Deploy ulang Supabase Edge Function `api` dari `supabase/functions/api/index.ts`.
4. Publish website terbaru, terutama `client.html`.
5. Buka Admin Client Portal → Addon Orders. Order yang memenuhi syarat akan menampilkan tombol **Hapus order belum dibayar**.

Tidak ada Supabase Secret baru yang diperlukan. Untuk order Fintar, API key Sandbox/Live yang sudah digunakan pada checkout wajib tetap tersedia agar server bisa memverifikasi status pembayaran dengan mode yang sama.

## Keamanan

- Endpoint mengharuskan sesi admin valid.
- Order berstatus `APPROVED` tidak bisa dihapus dengan fitur ini.
- Order dengan bukti pembayaran tidak bisa dihapus.
- Order dengan pembayaran Fintar/PayPal terkonfirmasi tidak bisa dihapus.
- Order PayPal API lama tidak bisa dihapus lewat jalur manual.
- Voucher, audit, dan perubahan order berjalan dalam satu transaksi PostgreSQL.
