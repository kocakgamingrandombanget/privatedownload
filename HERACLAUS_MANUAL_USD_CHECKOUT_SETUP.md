# Heraclaus Studio — Manual USD Checkout

Pembaruan ini mengganti alur checkout USD berbasis PayPal API/SociaBuzz external-redirect-only menjadi pembayaran manual dengan bukti wajib. Checkout IDR melalui Fintar tetap otomatis dan tidak diubah.

## Alur checkout

- **IDR:** server memaksa provider `fintar`; pembeli diarahkan ke Fintar Hosted Checkout seperti sebelumnya.
- **USD + PayPal:** server membuat order lokal, lalu halaman menampilkan penerima `jhayyan009@gmail.com`, total USD, dan ID order. Pembeli menyelesaikan pembayaran secara manual dan wajib mengunggah screenshot bukti.
- **USD + SociaBuzz:** server membuat order lokal, lalu halaman menampilkan tautan `https://sociabuzz.com/heraclausid/tribe`, total USD, dan ID order. Pembeli membayar, kembali ke checkout, lalu wajib mengunggah bukti.
- Semua order USD tetap `PENDING` sampai admin melihat bukti, memeriksa referensi transaksi, dan menekan ACC.

Checkout USD baru tidak memanggil PayPal REST API, tidak membutuhkan PayPal Client ID/Client Secret/Webhook ID, dan tidak mengarahkan pembeli ke PayPal OAuth/approval flow. Endpoint capture dan konfigurasi PayPal lama tetap ada untuk menjaga kompatibilitas order API lama yang masih tercatat.

## Instalasi

1. Jalankan `supabase/migrations/20261220_zzz_manual_usd_payment_receipts.sql` di Supabase SQL Editor. Migration ini bergantung pada migration checkout-currency-routing yang sudah dipasang sebelumnya.
2. Deploy `supabase/functions/api/index.ts` ke Edge Function `api`.
3. Publish file website terbaru, khususnya `payment.html` dan `client.html`.
4. Pastikan Supabase Storage bucket `receipts` sudah tersedia dan dapat digunakan oleh service role. Tidak perlu membuat bucket baru jika bucket tersebut sudah dipakai untuk bukti checkout lama.

## Supabase Secrets

Nilai default sudah sesuai alamat/tautan yang diberikan. Opsional, secret berikut dapat dipasang bila ingin mengatur ulang tujuan pembayaran dari server:

```env
PAYPAL_MANUAL_RECEIVER_EMAIL=jhayyan009@gmail.com
SOCIABUZZ_CHECKOUT_URL=https://sociabuzz.com/heraclausid/tribe
```

Fintar tetap menggunakan secret Live/Sandbox yang sudah ada. Jangan menghapus secret PayPal API lama selama masih ada order lama yang dibuat melalui PayPal API dan membutuhkan rekonsiliasi.

## Bukti pembayaran dan admin

- Bukti wajib berupa PNG, JPG/JPEG, atau WEBP dengan ukuran maksimum 3 MB.
- Server memeriksa token upload sekali pakai yang disimpan dalam hash di `buyer_meta`, status order, provider, mata uang, batas ukuran, dan magic bytes file.
- Bukti disimpan ke bucket `receipts` di folder `receipts/usd-orders/`.
- Admin → Addon Orders dapat membuka **View Receipt**.
- Untuk ACC PayPal/SociaBuzz manual, admin harus memasukkan ID/referensi transaksi setelah mencocokkan bukti. Database menolak perubahan status menjadi `APPROVED` bila bukti dan status verifikasi tidak lengkap.
- Order PayPal API lama masih memakai aturan capture selesai; order SociaBuzz yang sebelumnya sudah terverifikasi manual tetap kompatibel.
- Penolakan order manual melepaskan penggunaan voucher sesuai fungsi database yang sudah ada. Bukti tetap disimpan bersama riwayat order untuk audit.

## Catatan

- Instruksi checkout meminta nominal USD yang tepat dan ID order sebagai catatan bila penyedia pembayaran menyediakan kolom pesan.
- Tautan SociaBuzz adalah halaman TRIBE yang dibagikan pemilik toko; tidak ada invoice dinamis atau API SociaBuzz yang dibuat.
- Pembayaran tetap harus mengikuti klasifikasi dan ketentuan masing-masing penyedia pembayaran.
- Migration belum dijalankan otomatis ke proyek Supabase live. Jalankan SQL sebelum deploy API terbaru.
