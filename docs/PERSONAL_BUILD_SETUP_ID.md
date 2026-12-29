# Heradigital – Personal Build Admin Suite (ID)

Target website repository: `kocakgamingrandombanget/privatedownload`, branch `main`.
Private addon source: `kocakgamingrandombanget/admin-suite-source`, branch `main`.

## Isi paket
- `client.html` dan `client/index.html` (dashboard admin/member)
- `supabase/functions/api/index.ts`
- `supabase/migrations/20261224_admin_suite_personal_builds.sql`
- `supabase/migrations/20261225_admin_suite_personal_build_history.sql`
- `supabase/migrations/20261227_admin_suite_compatibility_matrix.sql`
- `supabase/migrations/20261229_admin_suite_source_commit_pinning.sql`
- `.github/workflows/build-admin-suite-personal.yml`
- `.github/workflows/scan-admin-suite-compatibility.yml`
- `.github/workflows/import-admin-suite-source.yml`
- `build/admin-suite/` (ZIP validator/importer, compatibility scanner, dan Protection Builder)

## Urutan pemasangan
1. Jalankan SQL migration yang belum diterapkan di Supabase SQL Editor secara berurutan. Paling penting untuk fitur upload source adalah `20261229_admin_suite_source_commit_pinning.sql`; migration itu menambah kolom commit/status rilis dan private staging bucket. **Workflow `supabase-deploy.yml` hanya deploy Edge Function, bukan menjalankan migration database.**
2. Siapkan Supabase Edge Function Secrets, GitHub Repository Secrets, dan Variables sesuai bagian di bawah.
3. Push perubahan ke branch `main`. Perubahan `supabase/**` akan memicu deploy Edge Function otomatis; perubahan `client.html` dan `client/index.html` akan dipublikasikan oleh GitHub Pages.
4. Setelah migration dan secret write-token siap, dashboard admin dapat dipakai untuk menerbitkan versi baru atau melakukan patch. Tidak perlu membuat Git tag/commit secara manual.

## Supabase Edge Function Secrets
Pertahankan secret lama `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64`, `SUPABASE_URL`, dan `SUPABASE_SERVICE_ROLE_KEY`. Tambahkan:
- `ADMIN_SUITE_BUILD_CALLBACK_SECRET` — random secret minimal 32 byte.
- `ADMIN_SUITE_GITHUB_TOKEN` — Fine-grained PAT dengan Actions Read and write untuk repo website.
- `ADMIN_SUITE_GITHUB_REPOSITORY` — `kocakgamingrandombanget/privatedownload`
- `ADMIN_SUITE_GITHUB_WORKFLOW` — `build-admin-suite-personal.yml`
- `ADMIN_SUITE_GITHUB_REF` — `main`

## GitHub Actions Repository Secrets (repo website)
- `HERADIGITAL_API_URL` — `https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api`
- `ADMIN_SUITE_BUILD_CALLBACK_SECRET` — nilai yang sama dengan Supabase.
- `SUPABASE_URL` — `https://rjapsznwuyklxezfufea.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` — service-role key project yang sama.
- `ADMIN_SUITE_SOURCE_TOKEN` — Fine-grained PAT Contents Read-only untuk checkout source oleh builder dan compatibility scanner.
- `ADMIN_SUITE_SOURCE_WRITE_TOKEN` — Fine-grained PAT terpisah dengan **Contents: Read and write** pada repo `kocakgamingrandombanget/admin-suite-source`. Token ini hanya dipakai workflow upload ZIP untuk membuat commit dan push tag immutable. Token read-only yang lama tidak cukup untuk proses commit.
Pertahankan secrets lama `SUPABASE_ACCESS_TOKEN` dan `SUPABASE_PROJECT_REF`.

## GitHub Actions Repository Variables (repo website)
- `ADMIN_SUITE_SOURCE_REPOSITORY` = `kocakgamingrandombanget/admin-suite-source`
- `ADMIN_SUITE_SOURCE_REF` = `main` untuk tahap awal.
- `ADMIN_SUITE_BP_PATH` = `AdminSuiteBP Pro`
- `ADMIN_SUITE_RP_PATH` = `AdminSuiteRP Pro`

Gunakan token GitHub yang berbeda untuk workflow dispatch (Actions Read/Write pada repo website), checkout source (Contents Read-only pada repo source), dan import source (Contents Read/Write pada repo source). Jangan simpan token atau service-role key di source code.

## Alur upload source ZIP
- Di form **Publish Global Release**, isi versi/tanggal/changelog lalu upload satu ZIP lengkap yang berisi tepat satu Behavior Pack dan satu Resource Pack.
- Di panel **Patch an Existing Release**, pilih versi tujuan dan upload ZIP BP + RP lengkap. Patch menggunakan source commit terpatok versi tersebut; untuk rilis lama yang sebelumnya menggunakan `main`, ZIP lengkap dipakai untuk menetapkan snapshot source pertama.
- Ukuran ZIP maksimal 50 MB. Sistem memvalidasi ZIP dan kedua manifest, menolak path traversal/symlink, memeriksa tipe modul serta UUID dependency BP/RP, lalu mengganti folder pack pada source repo.
- Workflow commit hanya membuat tag unik dan menyimpan SHA commit pada row rilis. Build personal dan compatibility scan selalu checkout SHA itu, bukan branch bergerak.
- Patch memperbarui SHA hanya pada release ID yang dipilih. Rilis lain tidak ikut berubah. Personal build baru memakai tag artifact berdasarkan source commit agar artifact lama tidak tertimpa.
- Ketika personal build diperbarui, metadata artifact dan source commit lama dipertahankan sampai build baru berhasil. Selama update berjalan atau gagal, tautan BDS/Realms lama tetap dapat digunakan. Setelah callback build baru sukses, metadata aktif diganti ke artifact baru.
- Jika import ZIP gagal sebelum commit, rilis baru menjadi FAILED; patch yang gagal mempertahankan source commit sebelumnya. Jika callback setelah commit sempat gagal, workflow mencoba mengirim ulang callback untuk merekonsiliasi SHA yang sudah ter-push.
- Jika compatibility scanner gagal, callback menandai hanya SHA yang sedang dipindai sebagai SCAN_FAILED. Callback dari scan lama akan diabaikan; build/update baru ditahan sampai scan ulang untuk SHA aktif berhasil.

## Format ZIP
```text
AdminSuite-Source.zip
├── AdminSuiteBP Pro/
│   ├── manifest.json
│   └── ...
└── AdminSuiteRP Pro/
    ├── manifest.json
    └── ...
```

## Catatan
- Worker memverifikasi token HERA2 dengan public key yang ada pada source; private key Supabase harus cocok. Nilainya tidak dapat diverifikasi dari luar karena secret tidak dibaca.
- Ikatan memakai `player.name` (gamertag), bukan XUID/perangkat.
- Realms build menghapus dependency `@minecraft/server-admin`; fitur yang membutuhkan modul itu tidak otomatis tersedia di Realms.
- Protection Builder memakai `eval()` + capability `script_eval`; kompatibilitas runtime Realm harus diuji pada Realm percobaan.
- Output personal build saat ini berupa `.mcaddon` yang berisi dua pack `.mcpack` terpisah (BDS dan Realms), bukan ZIP biasa yang hanya diganti ekstensi.

Dokumentasi teknis lengkap ada di `PERSONAL_BUILD_IMPLEMENTATION.md`.
