# Heraclaus Studio — Mobile Layout Update

**Tanggal:** 21 Desember 2026  
**Cakupan:** 16 halaman HTML

## Perubahan

- Menambahkan `mobile-responsive.css` sebagai lapisan responsif bersama yang dimuat oleh seluruh 16 halaman.
- Menyeragamkan gutter, jarak antarkomponen, perilaku tombol, batas lebar media, dan penanganan overflow pada layar kecil.
- Merapikan layout spesifik untuk katalog, changelog, portfolio, server directory, tools, web services, checkout, dashboard klien/admin, admin docs, dokumentasi, Glyph Studio, Pixel Art, Array Editor, Lumière, Privacy Policy, dan Terms of Service.
- Menyesuaikan modal, formulir, tabel lebar, panel editor, tab, dan navigasi agar dapat digunakan pada layar sentuh.
- Menjaga struktur data, integrasi, dan skrip fitur yang sudah ada; perubahan ini difokuskan pada CSS/layout.

## Ukuran layar sasaran

- Ponsel kecil: 320–359 px
- Ponsel umum: 360–430 px
- Ponsel lebar: 431–767 px
- Tablet dan desktop: aturan layout asli dipertahankan, dengan override utama aktif pada breakpoint mobile.

## Catatan validasi

- Seluruh 16 dokumen HTML diperiksa dan ditautkan ke stylesheet baru.
- CSS diperiksa secara sintaksis dan seluruh file aset/skrip asli dipertahankan.
- Rendering screenshot otomatis melalui browser headless tidak dapat dijalankan pada lingkungan kerja ini karena navigasi browser lokal diblokir. Karena itu, uji akhir pada perangkat/browser nyata tetap diperlukan, terutama untuk alur dashboard yang dirender secara dinamis dan modal yang bergantung pada data.
