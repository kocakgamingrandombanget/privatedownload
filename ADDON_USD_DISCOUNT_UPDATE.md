# Heraclaus Studio — Integrasi Harga IDR/USD dan Voucher Per Addon

## Harga produk

- Setiap addon berbayar menyimpan harga normal IDR dan USD secara terpisah.
- Harga diskon IDR (`discount_price_idr`) dan USD (`discount_price_usd`) juga terpisah.
- Nilai diskon `0` berarti tidak ada harga promo pada mata uang tersebut.
- Harga promo harus lebih rendah daripada harga normal pada mata uang yang sama.
- Harga IDR menggunakan Rupiah bulat; harga USD disimpan dengan dua angka desimal.

## Voucher

- Voucher dapat berlaku untuk semua addon (`ALL`) atau hanya addon terpilih (`SPECIFIC`).
- Untuk cakupan `SPECIFIC`, minimal belanja dan nilai diskon dihitung hanya dari addon yang memenuhi syarat; addon lain dalam keranjang tidak ikut mendapat potongan.
- Nilai diskon dan minimal belanja IDR/USD disimpan terpisah. Tidak ada konversi kurs otomatis.
- Tipe persentase (`PERCENT`) dan nominal tetap (`FIXED`) didukung untuk kedua mata uang.
- Validasi dan pembuatan order menghitung ulang harga dari database; nilai subtotal dari browser tidak dijadikan sumber kebenaran.
- Order baru menyimpan harga normal, potongan harga promo addon, potongan voucher yang dialokasikan per addon, harga akhir IDR/USD, dan status kelayakan voucher pada setiap item.
- Pembagian potongan voucher ke tiap item memakai alokasi proporsional dan pembulatan Rupiah/sen sehingga jumlah potongan item sama persis dengan total potongan voucher pada mata uang checkout.
- Penambahan `used_count` voucher dan insert order dilakukan dalam satu transaksi PostgreSQL. Order gagal tidak menghabiskan kuota; request bersamaan tidak dapat melampaui batas pemakaian.
- Order lama tetap dapat dibaca: UI menyediakan fallback untuk item yang belum memiliki rincian diskon per addon.

## Urutan deployment

1. Buka Supabase Dashboard → SQL Editor, lalu jalankan seluruh isi `supabase/migrations/20261220_addon_voucher_currency_integrity.sql` satu kali. Migration ini juga menambahkan kolom `discount_price_usd`; migration USD lama tetap aman jika pernah dijalankan.
2. Deploy ulang Edge Function yang sudah ada, yaitu `api`, menggunakan `supabase/functions/api/index.ts`.
3. Publikasikan file website terbaru (`index.html`, `client.html`, `payment.html`, `store-utils.js`, dan file proyek lain yang ikut dalam paket).

## Dampak pada data lama

- Tidak menghapus atau mengganti produk, harga normal, kode voucher, kuota yang sudah terpakai, pesanan lama, maupun kepemilikan Library.
- Nilai legacy dipakai untuk mengisi kolom mata uang yang belum tersedia; nilai currency-specific yang sudah terisi tidak ditimpa.
- Voucher lama tanpa pilihan addon tetap berlaku untuk semua addon.
- Rincian alokasi diskon per addon hanya tersedia untuk order baru. Data order lama tidak dapat dipecah kembali secara akurat karena harga item saat transaksi lama tidak selalu tersimpan lengkap.

## Pemeriksaan yang dilakukan

- Syntax TypeScript Edge Function berhasil ditranspilasi tanpa diagnostic sintaks.
- Inline JavaScript pada `index.html`, `client.html`, dan `payment.html` lolos `node --check`.
- Uji logika voucher: scope addon tertentu dalam IDR, voucher semua addon dalam USD, alokasi pembulatan hingga totalnya cocok, dan minimum belanja khusus addon.
- Migration belum dijalankan pada database Supabase live; jalankan langkah deployment di atas sebelum deploy API baru.
