HERACLAUS STUDIO — MOBILE REFINEMENT PATCH v2
==============================================

Paket ini dibuat khusus untuk branch main yang sudah memuat revisi mobile pertama.
Pemeriksaan terhadap repository kocakgamingrandombanget/privatedownload menunjukkan
bahwa seluruh 16 halaman HTML di main sudah memuat link ke mobile-responsive.css.
Karena itu paket ini sengaja hanya mengganti stylesheet tersebut; tidak menimpa HTML,
JavaScript, konfigurasi Supabase, migrasi, aset, atau fitur website lainnya.

ISI PAKET
---------
- mobile-responsive.css  (stylesheet lengkap hasil penyempurnaan mobile v2)

CARA MEMASANG
-------------
1. Ekstrak ZIP ini.
2. Salin mobile-responsive.css ke folder root website, menimpa file yang sudah ada.
3. Jangan menyalin atau mengganti file HTML dari arsip revisi lama.
4. Lakukan hard refresh di browser desktop (Ctrl+F5). Di ponsel, tutup tab situs,
   bersihkan cache situs bila tampilan lama masih tersimpan, lalu buka kembali.

CARA MEMASUKKAN KE GIT TANPA MENGULANG KONFLIK LAMA
-------------------------------------------------
Jika rebase lokal masih berjalan, batalkan dulu dengan:
    git rebase --abort

Lalu buat branch baru langsung dari origin/main terbaru:
    git fetch origin
    git branch backup/mobile-layout-adead3f adead3f
    git switch -c mobile-layout-refined origin/main

Salin file mobile-responsive.css dari paket ini ke root proyek, kemudian:
    git add mobile-responsive.css
    git commit -m "Refine mobile responsive layouts"
    git push -u origin mobile-layout-refined

Dengan cara ini, branch baru berangkat dari main terbaru dan hanya membawa satu file
perubahan. Commit lokal lama adead3f tetap disimpan pada branch backup sebagai cadangan;
perintah di atas tidak menghapus commit tersebut.

CATATAN
-------
- Jangan gunakan git push --force.
- Jangan mengganti 16 halaman HTML dengan halaman dari ZIP lama.
- Tautan stylesheet pada 16 halaman sudah ada, sehingga file ini langsung digunakan.
- Setelah mengganti CSS, hard refresh diperlukan bila browser masih menyimpan cache lama.

Validasi paket: CSS berhasil diparse tanpa error; isi ZIP diverifikasi setelah dibuat.
