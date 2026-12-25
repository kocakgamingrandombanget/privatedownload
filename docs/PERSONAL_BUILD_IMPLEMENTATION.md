# Panduan Lengkap Implementasi Personal Build
## Integrasi Heradigital, Private GitHub Repository, Admin Suite, dan Protection Builder

**Versi panduan:** 1.0  
**Tanggal:** 24 Desember 2026  
**Source Admin Suite acuan:** v1.69.13  
**Metode lisensi:** HERA2 · RSA-SHA256 · validasi lokal di addon  
**Platform keluaran:** Bedrock Dedicated Server (BDS) dan Minecraft Realms

---

## 1. Tujuan dan gambaran sistem

Panduan ini menjelaskan cara memasang sistem **Personal Build** agar setiap member Heradigital yang berhak mengunduh Admin Suite memperoleh paket addon yang sudah ditandatangani khusus untuk gamertag miliknya.

Member tidak perlu lagi membuka menu aktivasi Minecraft, menyalin token RSA yang panjang, atau memasukkan kode lisensi secara manual. Member cukup login ke Heradigital lalu menekan tombol **Buat Build Personal**. Website dan GitHub Actions akan membuat dua paket:

- **Paket BDS**, untuk Bedrock Dedicated Server.
- **Paket Realms**, untuk dunia yang akan dipasang ke Minecraft Realms.

Kedua paket membawa lisensi HERA2 yang sama-sama terikat pada gamertag member tersebut. Saat gamertag yang cocok masuk ke dunia, Admin Suite memeriksa tanda tangan RSA secara lokal dan mengaktifkan lisensi secara otomatis.

### Prinsip yang tidak boleh berubah

1. **Validasi tetap berada di dalam addon.** Addon memverifikasi tanda tangan RSA-SHA256 menggunakan public key yang tertanam di Behavior Pack.
2. **Private key tidak pernah masuk ke addon.** Private key hanya berada di Supabase Edge Function Secrets.
3. **Tidak ada permintaan HTTP lisensi dari addon.** Sistem lisensi tidak memakai `@minecraft/server-net`.
4. **Satu paket hanya untuk satu gamertag.** Website membuat token HERA2 dengan klaim `owner` sesuai gamertag member yang terdaftar.
5. **BDS dan Realms tetap dipisah.** Build Realms menghapus dependensi `@minecraft/server-admin`; build BDS mempertahankannya.
6. **World yang sudah terikat tidak boleh diambil alih.** Owner-lock disimpan di Dynamic Property terpisah dari token lisensi.
7. **Hak PRO dunia berbeda dari hak Owner.** Lisensi dunia tetap valid saat Owner offline. Pemain lain tetap dapat menjalankan fungsi yang memang diberikan melalui Role & Permission, tetapi tidak berubah menjadi Owner.

### Diagram alur

```text
Member APPROVED + Tier SUITE + Gamertag terdaftar
                        |
                        v
             Login ke Heradigital
                        |
                        v
              Klik Buat Build Personal
                        |
                        v
        Supabase API memeriksa kelayakan akun
                        |
                        v
       Supabase membuat token HERA2 untuk owner
                        |
                        v
       GitHub Actions menjalankan build worker
                        |
             +----------+----------+
             |                     |
             v                     v
       Checkout source       Ambil token build
       Admin Suite privat     dari API internal
             |                     |
             +----------+----------+
                        |
                        v
       Verifikasi signature RSA dan klaim owner
                        |
                        v
         Sisipkan token ke license_embedded.js
                        |
             +----------+----------+
             |                     |
             v                     v
          Build BDS             Build Realms
       server-admin tetap     server-admin dihapus
             |                     |
             +----------+----------+
                        |
                        v
      Unggah ZIP ke Supabase Storage privat
                        |
                        v
     Member mendapat tautan unduhan sementara
                        |
                        v
       Owner masuk ke dunia dengan gamertag cocok
                        |
                        v
       Addon memvalidasi RSA secara lokal
                        |
                        v
       Token + owner-lock disimpan di Dynamic Property
```

---

## 2. Komponen yang harus disiapkan

Sistem ini memakai tiga tempat yang berbeda. Jangan mencampur source addon privat dengan source website.

| Komponen | Isi | Lokasi |
|---|---|---|
| Repository Heradigital | Website, Supabase Function, migration, worker build, GitHub Actions workflow | Repository website Heradigital |
| Repository Admin Suite | Source BP dan RP yang menjadi bahan pembuatan paket | Repository GitHub **private** khusus Admin Suite |
| Supabase | Database member, antrean build, HERA2 signing key, Storage privat | Project Supabase Heradigital |

### Berkas yang disediakan

1. `Heradigital_PersonalBuild_Update.zip` — source website dan pipeline Personal Build.
2. `AdminSuite_PersonalLicense_Source_1.69.13.zip` — source Admin Suite yang sudah disiapkan untuk lisensi personal.
3. File panduan ini — langkah konfigurasi dan pengujian.

**Jangan mengunggah `AdminSuite_PersonalLicense_Source_1.69.13.zip` ke repository website publik.** Isinya adalah source lengkap addon yang seharusnya disimpan di repository privat.

---

## 3. Persiapan dan pencadangan sebelum perubahan

Kerjakan seluruh tahap awal di branch percobaan atau salinan repository. Jangan langsung mengubah branch produksi sebelum build uji berhasil.

### 3.1 Cadangkan repository Heradigital

1. Pastikan seluruh perubahan website yang sedang berjalan sudah tersimpan.
2. Buat branch backup, misalnya `backup-before-personal-build`.
3. Buat branch implementasi, misalnya `feature/personal-admin-suite-build`.
4. Unduh ZIP repository saat ini sebagai cadangan tambahan.
5. Jangan menghapus file migration lama atau mengganti skema database secara manual.

### 3.2 Cadangkan repository Admin Suite

1. Simpan commit atau tag source Admin Suite yang saat ini digunakan.
2. Buat branch backup, misalnya `backup-admin-suite-1.69.13`.
3. Siapkan branch baru untuk source lisensi personal.
4. Pastikan file RP, BP, tekstur, model, UI, dan resource lain ikut tersimpan lengkap.

### 3.3 Cadangkan konfigurasi Supabase

Sebelum deploy:

- Pastikan project ref Supabase tercatat.
- Simpan backup database atau gunakan fasilitas backup yang tersedia pada paket Supabase.
- Catat nama secret yang sudah ada, tetapi jangan menyalin nilai rahasianya ke dokumen atau repository.
- Pastikan nilai `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64` yang sekarang digunakan masih tersedia.

**Peringatan kunci RSA:** jangan membuat pasangan RSA baru dan jangan mengganti private key atau public key pada tahap ini. Keduanya harus tetap berpasangan agar token HERA2 lama dan baru dapat diverifikasi oleh addon.

---

## 4. Menyiapkan repository privat Admin Suite

Repository ini menjadi satu-satunya sumber resmi yang dibaca oleh GitHub Actions setiap kali member meminta paket personal.

### 4.1 Masukkan source ke repository privat

1. Buat repository GitHub baru dan atur visibilitasnya menjadi **Private**, atau gunakan repository Admin Suite privat yang sudah tersedia.
2. Ekstrak `AdminSuite_PersonalLicense_Source_1.69.13.zip` di komputer.
3. Unggah folder berikut ke root repository:
   - `AdminSuiteBP Pro/`
   - `AdminSuiteRP Pro/`
4. Pertahankan struktur folder dan nama file. Jangan hanya mengunggah folder `scripts`.
5. Commit source ke branch yang akan digunakan builder.

Struktur minimal yang harus ditemukan worker:

```text
Private-Admin-Suite/
├── AdminSuiteBP Pro/
│   ├── manifest.json
│   └── scripts/
│       ├── .core.js
│       ├── validation.js
│       ├── license_crypto.js
│       ├── license_embedded.js
│       ├── license_public_key.js
│       ├── main.js
│       └── permissions.js
└── AdminSuiteRP Pro/
    ├── manifest.json
    ├── textures/
    ├── models/
    ├── ui/
    └── ...
```

Source sebenarnya berisi lebih banyak folder. Diagram di atas hanya memperlihatkan struktur penting yang harus tersedia.

### 4.2 Periksa file lisensi sebelum commit

**A. `AdminSuiteBP Pro/scripts/license_embedded.js`**

File ini harus tetap berupa placeholder kosong di repository sumber:

```js
// Personal-build placeholder. The Heradigital backend replaces this file per approved member.
// Never commit a real member token to the private source repository.
export const EMBEDDED_LICENSE_TOKEN = "";
```

Worker akan mengganti isi file tersebut pada salinan sementara ketika membuat paket untuk member. Jangan memasukkan token member tertentu ke branch atau tag source.

**B. `AdminSuiteBP Pro/scripts/license_public_key.js`**

Pertahankan public key yang sudah berpasangan dengan private key Supabase. Jangan membuat key baru hanya untuk mengaktifkan Personal Build.

Worker membaca konstanta berikut dari file ini:

- `LICENSE_PUBLIC_MODULUS_HEX` — modulus RSA 2048-bit berupa 512 karakter heksadesimal.
- `LICENSE_PUBLIC_EXPONENT` — bernilai `65537`.

Jangan mengganti nama konstanta atau mengubah formatnya tanpa memperbarui worker.

**C. File validator dan permission**

Pastikan source memuat patch Personal License pada:

- `scripts/validation.js`
- `scripts/license_crypto.js`
- `scripts/main.js`
- `scripts/permissions.js`
- `scripts/.core.js`

Worker akan menolak source yang belum memiliki aktivasi otomatis, owner-lock, atau pemeriksaan Role & Permission yang diperlukan.

### 4.3 Pilih branch atau tag source

Buat commit dan catat nama branch/tag. Untuk produksi, lebih baik gunakan tag versi yang tidak berubah, misalnya:

```text
personal-license-1.69.13-r1
```

Tag yang tetap membuat build lebih mudah diaudit: setiap paket dapat ditelusuri ke commit source yang benar. Jika memakai branch `main`, perubahan source berikutnya akan otomatis memengaruhi build member yang dibuat setelah perubahan tersebut.

---

## 5. Memasang perubahan ke repository Heradigital

Ekstrak `Heradigital_PersonalBuild_Update.zip`. Gabungkan isinya ke repository Heradigital dengan mempertahankan struktur direktori.

Pastikan berkas penting berikut berada pada lokasi yang benar:

| Berkas | Fungsi |
|---|---|
| `client.html` | Tombol dan tampilan pembuatan paket personal di portal member |
| `supabase/functions/api/index.ts` | API pembuatan job, callback worker, pemeriksaan member, dan tautan unduhan |
| `supabase/migrations/20261224_admin_suite_personal_builds.sql` | Membuat tabel antrean build dan bucket Storage privat |
| `build/admin-suite/build-admin-suite-personal.mjs` | Worker yang membuat paket BDS dan Realms |
| `build/admin-suite/report-build-failure.mjs` | Mengirim informasi kegagalan build ke API |
| `build/admin-suite/package.json` | Dependensi worker dan Protection Builder |
| `build/admin-suite/protection/` | Mesin Protection Builder yang digunakan worker |
| `.github/workflows/build-admin-suite-personal.yml` | Workflow GitHub Actions untuk satu permintaan build |

Jangan menghapus file website lain. Perubahan Personal Build harus digabungkan dengan website yang sudah berjalan, bukan mengganti seluruh isi repository dengan folder yang hanya berisi file baru.

Setelah menggabungkan source:

1. Periksa `git status`.
2. Pastikan file yang tidak berkaitan dengan perubahan ini tidak terhapus.
3. Commit ke branch implementasi.
4. Jangan deploy ke domain produksi sebelum migrasi dan konfigurasi rahasia siap.

---

## 6. Menjalankan migrasi database Supabase

Migration yang dipakai:

```text
supabase/migrations/20261224_admin_suite_personal_builds.sql
```

Migration ini membuat:

- Tabel `public.admin_suite_personal_builds` untuk antrean dan status build.
- Indeks berdasarkan member dan status job.
- Pembatas agar satu member tidak memiliki lebih dari satu job berstatus `QUEUED` atau `BUILDING` secara bersamaan.
- Row Level Security pada tabel build.
- Bucket Storage `admin-suite-personal-builds` yang bersifat **private**, dengan batas ukuran file 50 MB dan tipe ZIP.

### 6.1 Cara menjalankan melalui Supabase Dashboard

1. Buka project Supabase yang digunakan Heradigital.
2. Masuk ke **SQL Editor**.
3. Buat query baru.
4. Buka file `20261224_admin_suite_personal_builds.sql` dari repository.
5. Salin seluruh isi file ke SQL Editor.
6. Jalankan query satu kali.
7. Pastikan tidak ada pesan error.

Jangan membuat tabel atau bucket yang sama secara manual jika migration sudah berhasil.

### 6.2 Pemeriksaan setelah migration

Buka **Table Editor** dan pastikan tabel ini tersedia:

```text
public.admin_suite_personal_builds
```

Buka **Storage** dan pastikan bucket berikut tersedia:

```text
admin-suite-personal-builds
```

Pastikan bucket berstatus **Private**, bukan Public. Migration tidak membuat policy baca langsung untuk `anon` atau `authenticated`. API backend menggunakan service-role key dan member menerima URL unduhan sementara.

### 6.3 Kolom dan status job

| Status | Arti |
|---|---|
| `QUEUED` | Permintaan sudah diterima dan menunggu runner |
| `BUILDING` | Runner sudah mengambil job dan sedang membuat paket |
| `READY` | Dua paket berhasil dibuat dan metadata unduhan tersimpan |
| `FAILED` | Build gagal atau job tidak lagi memenuhi syarat |

Job memiliki batas waktu 24 jam. Token dalam record job akan disamarkan (`[REDACTED]`) setelah build selesai atau gagal.

**Jangan menghapus tabel atau bucket ini untuk mengulang build.** Jika build gagal, periksa penyebabnya lalu minta member membuat build baru dari portal.

---

## 7. Mengatur Supabase Edge Function Secrets

Personal Build membutuhkan beberapa secret tambahan. Pengaturan ini dilakukan pada project Supabase yang sama dengan website Heradigital.

Buka bagian pengelolaan **Edge Function Secrets** pada Supabase Dashboard. Nama menu dapat berubah mengikuti tampilan Dashboard, tetapi secret harus tersedia untuk Edge Function `api`.

### 7.1 Secret yang harus tersedia

| Nama secret | Nilai yang harus dimasukkan |
|---|---|
| `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64` | Private key RSA PKCS#8 Base64 yang sudah digunakan oleh sistem HERA2 saat ini. Pertahankan nilai lama. |
| `ADMIN_SUITE_BUILD_CALLBACK_SECRET` | Secret acak baru minimal 32 byte. Nilai yang sama akan dipasang di GitHub repository Heradigital. |
| `ADMIN_SUITE_GITHUB_TOKEN` | Fine-grained GitHub token untuk memicu workflow pada repository Heradigital. |
| `ADMIN_SUITE_GITHUB_REPOSITORY` | Nama repository Heradigital dalam format `pemilik/nama-repository`. |
| `ADMIN_SUITE_GITHUB_WORKFLOW` | `build-admin-suite-personal.yml`. |
| `ADMIN_SUITE_GITHUB_REF` | Branch tempat workflow berada, biasanya `main`. |

Project juga harus tetap memiliki secret Supabase yang sudah dipakai API saat ini, terutama:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Jangan mengganti atau menghapus secret lama yang digunakan fitur website lainnya.

### 7.2 Membuat callback secret

Buat satu secret acak dengan panjang minimal 32 byte. Contoh melalui Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Perintah menghasilkan teks acak 64 karakter heksadesimal. Salin hasilnya ke tempat penyimpanan rahasia sementara.

Masukkan nilai yang sama persis ke:

- Supabase Secret `ADMIN_SUITE_BUILD_CALLBACK_SECRET`.
- GitHub Repository Secret `ADMIN_SUITE_BUILD_CALLBACK_SECRET`.

Jangan memasukkan nilainya ke source code, file `.env` yang di-commit, issue GitHub, atau chat publik. Jika nilainya berbeda, worker akan ditolak oleh API internal.

### 7.3 Membuat token GitHub untuk memicu workflow

Buat Fine-grained Personal Access Token khusus untuk repository Heradigital yang berisi workflow `build-admin-suite-personal.yml`.

Atur akses sesempit mungkin:

- Repository access: hanya repository Heradigital yang menjalankan workflow.
- Repository permissions: **Actions — Read and write**.
- Metadata: akses baca yang diwajibkan GitHub.

Simpan token tersebut sebagai secret Supabase:

```text
ADMIN_SUITE_GITHUB_TOKEN
```

Token ini digunakan API untuk mengirim perintah `workflow_dispatch`. Token ini bukan private key RSA dan bukan token yang dipasang di addon.

### 7.4 Isi repository Heradigital

Contoh jika repository website berada di `heraclaus/heradigital`:

```text
ADMIN_SUITE_GITHUB_REPOSITORY = heraclaus/heradigital
ADMIN_SUITE_GITHUB_WORKFLOW = build-admin-suite-personal.yml
ADMIN_SUITE_GITHUB_REF = main
```

Ganti `heraclaus/heradigital` sesuai repository sebenarnya. Pastikan file workflow sudah ada pada branch yang dipilih.

---

## 8. Mengatur GitHub Actions pada repository Heradigital

Workflow dijalankan dari repository website Heradigital, tetapi source addon diambil dari repository privat yang berbeda.

Buka repository Heradigital, kemudian masuk ke:

**Settings → Secrets and variables → Actions**

Pada bagian ini ada dua jenis konfigurasi: **Repository secrets** dan **Repository variables**. Jangan menukar tempat keduanya.

### 8.1 Tambahkan Repository Secrets

| Nama secret | Nilai |
|---|---|
| `HERADIGITAL_API_URL` | URL Edge Function API, format `https://PROJECT_REF.supabase.co/functions/v1/api` |
| `ADMIN_SUITE_BUILD_CALLBACK_SECRET` | Nilai acak yang sama persis dengan secret di Supabase |
| `SUPABASE_URL` | URL project Supabase, misalnya `https://PROJECT_REF.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key project Supabase yang sama |
| `ADMIN_SUITE_SOURCE_TOKEN` | Fine-grained GitHub token untuk membaca repository privat Admin Suite |

**Jangan gunakan `anon` key sebagai pengganti `SUPABASE_SERVICE_ROLE_KEY`.** Worker harus dapat mengunggah berkas ke bucket privat dan memperbarui data build melalui hak backend.

### 8.2 Membuat token baca source Admin Suite

Buat Fine-grained Personal Access Token kedua, terpisah dari token pemicu workflow.

Atur:

- Repository access: hanya repository Admin Suite privat.
- Repository permissions: **Contents — Read-only**.
- Metadata: akses baca yang diwajibkan GitHub.

Simpan hasil token sebagai:

```text
ADMIN_SUITE_SOURCE_TOKEN
```

Token ini hanya dipakai oleh langkah `actions/checkout` untuk mengambil source Admin Suite. Jangan memberikan izin tulis jika tidak diperlukan.

### 8.3 Tambahkan Repository Variables

| Nama variable | Contoh nilai | Keterangan |
|---|---|---|
| `ADMIN_SUITE_SOURCE_REPOSITORY` | `heraclaus/private-admin-suite` | Format `pemilik/nama-repository` dari repository addon privat |
| `ADMIN_SUITE_SOURCE_REF` | `personal-license-1.69.13-r1` | Nama branch, tag, atau ref source yang akan dibangun |
| `ADMIN_SUITE_BP_PATH` | `AdminSuiteBP Pro` | Opsional; path BP relatif dari root repository source |
| `ADMIN_SUITE_RP_PATH` | `AdminSuiteRP Pro` | Opsional; path RP relatif dari root repository source |

Jika folder `AdminSuiteBP Pro` dan `AdminSuiteRP Pro` berada langsung di root repository, kedua variable path boleh dikosongkan. Worker akan mencari folder tersebut secara otomatis.

Jika folder berada di dalam subdirektori, isi path relatifnya. Contoh:

```text
packs/AdminSuiteBP Pro
packs/AdminSuiteRP Pro
```

Perhatikan ejaan, spasi, dan huruf besar/kecil nama folder. Nilai path harus sesuai dengan struktur repository sebenarnya.

### 8.4 Pastikan workflow tersedia

File workflow harus berada pada:

```text
.github/workflows/build-admin-suite-personal.yml
```

Commit dan push file tersebut ke branch yang diatur oleh `ADMIN_SUITE_GITHUB_REF`.

Workflow menggunakan runner Ubuntu dan Node.js 22. Workflow akan:

1. Memeriksa konfigurasi source privat.
2. Checkout repository Admin Suite privat.
3. Mencatat commit source yang digunakan.
4. Memasang dependensi Protection Builder.
5. Menjalankan worker Personal Build.
6. Mengunggah hasil BDS dan Realms ke Supabase Storage.
7. Melaporkan status `READY` atau `FAILED` ke API.

---

## 9. Deploy Supabase API dan website

Lakukan deployment setelah migration, source, secret, dan GitHub Actions sudah disiapkan.

### 9.1 Deploy Edge Function `api`

Perubahan API berada di:

```text
supabase/functions/api/index.ts
```

Project saat ini menggunakan konfigurasi `verify_jwt = false` untuk function `api`; autentikasi member/admin dilakukan oleh mekanisme aplikasi yang sudah ada. Pertahankan perilaku konfigurasi tersebut kecuali kamu sedang melakukan perubahan autentikasi terpisah.

Jika menggunakan Supabase CLI secara manual:

```bash
supabase login
supabase link --project-ref PROJECT_REF
supabase functions deploy api --no-verify-jwt
```

Ganti `PROJECT_REF` dengan project ref Supabase Heradigital. Jangan menuliskan service-role key di perintah deploy atau di file source.

Jika workflow deployment Supabase yang sudah ada di repository Heradigital aktif, push perubahan folder `supabase/` ke branch yang dipantau workflow tersebut. Pastikan GitHub Secrets deployment lama masih tersedia, terutama `SUPABASE_ACCESS_TOKEN` dan `SUPABASE_PROJECT_REF` jika workflow itu menggunakannya.

### 9.2 Deploy website statis

Upload/deploy perubahan `client.html` bersama file website yang terkait melalui hosting yang saat ini digunakan Heradigital.

Jangan hanya mengganti file lokal di komputer. Pastikan perubahan sudah benar-benar tampil pada domain website yang digunakan member.

### 9.3 Pemeriksaan endpoint

Buka URL health API yang sudah digunakan website:

```text
https://PROJECT_REF.supabase.co/functions/v1/api
```

Periksa melalui mekanisme health check yang tersedia di API. Pastikan function berjalan tanpa error sebelum menguji pembuatan paket.

---

## 10. Pemeriksaan akun member sebelum build

Member hanya bisa membuat paket ketika akun memenuhi syarat berikut:

| Syarat | Nilai yang diperlukan |
|---|---|
| Status member | `APPROVED` |
| Account tier | `SUITE` |
| Gamertag | Terisi, 1–32 karakter, tidak mengandung karakter kontrol |
| Login portal | Login member valid dan masih berlaku |

Sebelum uji pertama:

1. Buka dashboard admin Heradigital.
2. Temukan akun test member.
3. Pastikan status akun `APPROVED`.
4. Pastikan tier akun `SUITE`.
5. Pastikan gamertag terdaftar adalah gamertag Minecraft yang benar.
6. Minta member logout lalu login kembali setelah perubahan profil/tier agar data sesi diperbarui.

Worker memeriksa ulang status member, tier, dan gamertag sebelum mengambil job. Jika data akun berubah setelah job dibuat tetapi sebelum worker memprosesnya, build akan ditolak.

**Penting:** binding saat ini menggunakan `player.name` dari Minecraft Bedrock dan perbandingan nama tidak membedakan huruf besar/kecil. Ini adalah binding gamertag, bukan penguncian berdasarkan XUID atau perangkat. Untuk BDS, aktifkan autentikasi Xbox Live dan jangan mengandalkan mode offline sebagai bukti identitas.

---

## 11. Cara member membuat paket personal

Setelah website, API, migration, dan workflow sudah aktif:

1. Member login ke `heradigital.my.id`.
2. Buka Library atau halaman unduhan Admin Suite.
3. Pilih Admin Suite.
4. Tekan **Buat Build Personal**.
5. Website mengirim permintaan ke API.
6. API memastikan akun memiliki tier `SUITE` dan gamertag terdaftar.
7. API membuat token HERA2 bertanda tangan RSA untuk gamertag tersebut.
8. API membuat job `QUEUED` lalu memicu GitHub Actions.
9. Halaman member memantau status job secara berkala.
10. Setelah status `READY`, portal menampilkan dua tombol unduhan:
    - **Unduh Paket BDS**
    - **Unduh Paket Realms**

Satu member hanya boleh memiliki satu job aktif (`QUEUED` atau `BUILDING`) pada satu waktu. Jika tombol ditekan berulang saat job masih aktif, API akan mengembalikan job aktif yang sama, bukan membuat antrean paralel baru.

### Masa berlaku unduhan

- Job build berlaku maksimal 24 jam.
- URL unduhan bertanda tangan berlaku 15 menit.
- Jika URL unduhan sudah kedaluwarsa tetapi job masih dalam masa berlakunya, buka kembali halaman unduhan/status agar API membuat URL baru.
- Jika job sudah kedaluwarsa atau gagal, minta member membuat Personal Build baru.

File di Storage tetap privat. Member tidak diberikan akses publik permanen ke bucket.

---

## 12. Apa yang dilakukan build worker

Worker berada di:

```text
build/admin-suite/build-admin-suite-personal.mjs
```

Untuk setiap permintaan, worker melakukan pemeriksaan berikut:

1. Mengambil satu job yang sesuai dengan `build_id`.
2. Memastikan job masih `QUEUED` dan belum kedaluwarsa.
3. Memeriksa ulang member, status approval, tier `SUITE`, dan gamertag.
4. Mengunci job menjadi `BUILDING` agar tidak diambil runner lain.
5. Checkout source BP dan RP dari repository Admin Suite privat.
6. Memastikan source mempunyai file dan patch lisensi personal yang diperlukan.
7. Memastikan source tidak memakai `@minecraft/server-net` untuk aktivasi lisensi.
8. Memverifikasi signature RSA HERA2 terhadap public key dalam source addon.
9. Memastikan klaim `owner` dalam token sama dengan gamertag job.
10. Menanamkan token ke `scripts/license_embedded.js` pada salinan build.
11. Menjalankan Protection Builder.
12. Menghasilkan paket BDS dan Realms.
13. Mengunggah kedua paket ke bucket Storage privat.
14. Mengirim checksum SHA-256 dan metadata source ke API.
15. Mengubah status job menjadi `READY` dan menghapus token dari kolom antrean.

Jika tahap build gagal, worker melaporkan job sebagai `FAILED`. Token antrean disamarkan dan member perlu mengulangi permintaan setelah penyebabnya diperbaiki.

### Nama hasil build

```text
AdminSuite_BDS_Personal.zip
AdminSuite_Realms_Personal.zip
```

Setiap ZIP berisi dua folder pack:

```text
AdminSuiteBP Pro/
AdminSuiteRP Pro/
```

ZIP hasil worker adalah arsip yang harus diekstrak. Jangan menganggap file ZIP tersebut otomatis memiliki struktur root `.mcaddon` yang bisa langsung diimpor hanya dengan mengganti ekstensi.

---

## 13. Perbedaan paket BDS dan Realms

| Bagian | Paket BDS | Paket Realms |
|---|---|---|
| Validasi HERA2 | Lokal di addon | Lokal di addon |
| Token personal | Tertanam | Tertanam |
| `@minecraft/server-net` | Tidak dipakai untuk lisensi | Tidak dipakai untuk lisensi |
| `@minecraft/server-admin` | Dipertahankan | Dihapus dari manifest BP |
| Protection Builder | Digunakan | Digunakan |
| Owner-lock | Aktif | Aktif |
| Role & Permission | Tetap diproses | Tetap diproses sejauh modul/API yang dipakai tersedia |

Build Realms dibuat dengan memodifikasi manifest BP dan menghapus dependensi `@minecraft/server-admin`. Fitur yang benar-benar membutuhkan modul tersebut tidak dapat dianggap tersedia di Realms hanya karena manifest-nya sudah dihapus. Karena itu, tes pada Realm percobaan tetap wajib.

Protection Builder yang disertakan menggunakan pemuatan Hybrid berbasis `eval()`. Worker menambahkan capability `script_eval` pada manifest BP sesuai kebutuhan builder. Kemampuan ini harus diuji pada versi Bedrock dan Realms sasaran. Build yang lolos pemeriksaan statis belum otomatis membuktikan bahwa runtime Realms menerima seluruh modul dan capability.

---

## 14. Memasang paket pada BDS

Langkah berikut menggunakan pemasangan pack secara manual. Lokasi direktori menyesuaikan folder instalasi BDS dan nama world yang digunakan.

### 14.1 Ekstrak paket

1. Unduh **Paket BDS**.
2. Ekstrak ZIP ke folder sementara.
3. Pastikan terdapat `AdminSuiteBP Pro` dan `AdminSuiteRP Pro`.
4. Jangan mengubah isi file `manifest.json` atau folder `scripts`.

### 14.2 Salin ke direktori world BDS

Salin:

- Folder `AdminSuiteBP Pro` ke direktori `behavior_packs` milik world.
- Folder `AdminSuiteRP Pro` ke direktori `resource_packs` milik world.

Contoh struktur world:

```text
worlds/<NAMA_WORLD>/
├── behavior_packs/
│   └── AdminSuiteBP Pro/
└── resource_packs/
    └── AdminSuiteRP Pro/
```

Jika server sudah memiliki pack lain, jangan menghapus folder atau entri pack yang lama.

### 14.3 Aktifkan pack pada world

BDS membaca daftar pack dari file berikut di folder world:

```text
world_behavior_packs.json
world_resource_packs.json
```

Gunakan UUID dan versi dari manifest paket personal yang diekstrak. Untuk source v1.69.13 yang disediakan:

**Behavior Pack**

```json
[
  {
    "pack_id": "b05214ca-bd0f-4264-a70f-c8e7ea4af4c8",
    "version": [1, 69, 13]
  }
]
```

**Resource Pack**

```json
[
  {
    "pack_id": "4fef30f2-0cc9-4c1c-927a-6f2e25788a4b",
    "version": [1, 69, 13]
  }
]
```

Jika file tersebut sudah berisi pack lain, tambahkan objek Admin Suite ke array yang sudah ada. Jangan menimpa daftar pack lain.

### 14.4 Mulai ulang dan uji

1. Hentikan BDS secara normal.
2. Pastikan `server.properties` menunjuk ke world yang benar.
3. Jalankan kembali BDS.
4. Masuk menggunakan akun Xbox Live dengan gamertag yang sesuai dengan paket.
5. Periksa log server dan pesan aktivasi Admin Suite.
6. Pastikan Resource Pack termuat pada client.

Jangan langsung menguji pada world produksi. Gunakan salinan world untuk pengujian pertama.

---

## 15. Memasang paket pada Minecraft Realms

Gunakan **Paket Realms**, bukan Paket BDS.

### 15.1 Siapkan pack pada perangkat Minecraft lokal

1. Unduh `AdminSuite_Realms_Personal.zip`.
2. Ekstrak ZIP.
3. Ambil folder `AdminSuiteBP Pro` dan `AdminSuiteRP Pro`.
4. Pasang kedua pack ke direktori pack Minecraft Bedrock pada perangkat yang digunakan untuk mengelola Realm, atau kemas masing-masing folder sebagai pack Minecraft yang dapat diimpor dengan `manifest.json` tetap berada di root pack.
5. Buka Minecraft dengan akun yang akan mengelola Realm.

Lokasi folder `com.mojang` berbeda menurut versi Minecraft, Windows Store/Launcher, dan perangkat. Pastikan folder pack hasil ekstraksi berada pada direktori Behavior Pack dan Resource Pack yang benar.

### 15.2 Aktifkan pada world lokal terlebih dahulu

1. Buat salinan world percobaan.
2. Buka pengaturan world.
3. Aktifkan Admin Suite BP pada bagian Behavior Packs.
4. Aktifkan Admin Suite RP pada bagian Resource Packs.
5. Pastikan kedua pack menampilkan versi yang sesuai.
6. Jalankan world lokal dan cek apakah script dapat dimulai.
7. Masuk dengan gamertag pemilik lisensi.
8. Periksa apakah lisensi otomatis aktif.

### 15.3 Unggah world percobaan ke Realm

1. Pastikan world lokal yang sudah diuji adalah salinan, bukan satu-satunya world utama.
2. Dari menu pengelolaan Realms, pilih slot world percobaan.
3. Gunakan fungsi penggantian/upload world dari perangkat pengelola.
4. Tunggu proses unggah selesai.
5. Masuk ke Realm menggunakan gamertag pemilik lisensi.
6. Periksa fungsi Admin Suite dan log/perilaku runtime yang dapat diamati.

Jika Realm menolak memuat script, periksa pesan error yang berkaitan dengan `script_eval`, modul API, atau fitur yang memerlukan `@minecraft/server-admin`. Jangan menyimpulkan kompatibilitas Realms hanya dari keberhasilan build ZIP.

---

## 16. Cara kerja aktivasi otomatis dan pengikatan world

Lisensi tidak lagi diaktifkan melalui form input. Aktivasi dimulai ketika pemain masuk ke world dan addon memeriksa token yang sudah tertanam di paket personal.

### 16.1 World baru

1. Member A mengunduh paket personal untuk gamertag A.
2. Paket dipasang pada world baru.
3. Gamertag yang berbeda boleh masuk lebih dahulu, tetapi tidak dapat mengaktifkan lisensi A.
4. Ketika gamertag A masuk, addon memverifikasi signature HERA2.
5. Addon membandingkan klaim `owner` dengan `player.name`.
6. Jika cocok, token disimpan di Dynamic Property world dan owner-lock dibuat.

### 16.2 World dibagikan kepada orang lain

Misalnya World A sudah diaktifkan oleh `Nozeous`, lalu file world dikirim ke `PlayerB`.

- Token HERA2 di world tetap berisi owner `Nozeous`.
- Owner-lock tetap mencatat `Nozeous`.
- Paket personal milik `PlayerB` tidak dapat mengganti token atau owner-lock world itu.
- `PlayerB` tidak menjadi Owner hanya karena memiliki salinan world.
- Jika `PlayerB` diberi Role dan permission tertentu, izin yang diberikan melalui Role & Permission tetap dapat digunakan.

Owner-lock disimpan dengan Dynamic Property terpisah:

```text
heraclaus_license_owner_lock_v1
```

Token lisensi disimpan pada:

```text
heraclaus_license_token_v3
```

Menghapus/nonaktifkan token tidak otomatis menghapus owner-lock. Ini mencegah world yang sudah terikat berpindah kepemilikan hanya karena token dihapus.

### 16.3 Owner offline dan Role & Permission

Status lisensi PRO dunia diperiksa dari token valid yang tersimpan di world. Pemeriksaan ini tidak mensyaratkan Owner sedang online.

Pemain lain tetap dapat memakai fitur yang permission-nya diberikan melalui role. Namun:

- Role tidak menjadikan pemain tersebut Owner.
- Permission role tidak boleh melewati status lisensi PRO yang tidak valid atau kedaluwarsa.
- Menu dan tindakan khusus Owner tetap memerlukan kecocokan dengan owner pada token.

Dengan demikian, server tetap dapat dikelola oleh Moderator/Admin ketika pemilik lisensi offline.

### 16.4 Pemulihan dan pembaruan token

- Build baru untuk gamertag yang sama dapat memperbarui receipt lama sesuai aturan `issuedAt`.
- Build untuk gamertag berbeda tidak boleh mengambil alih world yang sudah memiliki token/owner-lock.
- Jika token rusak, pemulihan hanya diizinkan jika owner-lock yang sudah tersimpan membuktikan bahwa pemain yang masuk adalah pemilik yang sama.
- Jika owner-lock tidak cocok, jangan menghapus Dynamic Property secara manual untuk memaksa aktivasi. Selidiki asal world dan pemilik lisensi terlebih dahulu.

---

## 17. Pengujian wajib sebelum dipakai member

Buat setidaknya dua akun test:

- **Member A:** status `APPROVED`, tier `SUITE`, gamertag `Nozeous`.
- **Member B:** akun lain dengan gamertag berbeda, misalnya `PlayerB`.

Gunakan world percobaan terpisah untuk setiap skenario.

### 17.1 Tes pipeline website

- [ ] Member A dapat login.
- [ ] Tombol **Buat Build Personal** terlihat untuk akun Suite.
- [ ] API membuat job `QUEUED`.
- [ ] GitHub Actions workflow terpicu.
- [ ] Job berubah menjadi `BUILDING`.
- [ ] Worker membaca repository privat.
- [ ] Worker lulus verifikasi signature dan owner.
- [ ] ZIP BDS dan Realms terunggah ke bucket privat.
- [ ] Job berubah menjadi `READY`.
- [ ] Portal menampilkan dua tombol unduhan.
- [ ] URL unduhan hanya dapat digunakan selama masa berlaku signed URL.

### 17.2 Tes binding gamertag

- [ ] Pasang paket A pada world baru.
- [ ] Masuk terlebih dahulu dengan PlayerB.
- [ ] Pastikan PlayerB tidak dapat mengaktifkan lisensi A.
- [ ] Masuk dengan Nozeous.
- [ ] Pastikan lisensi otomatis aktif.
- [ ] Periksa token dan owner-lock tersimpan.

### 17.3 Tes distribusi world

- [ ] Salin world yang sudah aktif untuk Nozeous.
- [ ] Buka salinan dengan PlayerB.
- [ ] Pastikan PlayerB tidak menjadi Owner.
- [ ] Pastikan PlayerB tidak dapat menimpa token.
- [ ] Pastikan tindakan Owner-only ditolak untuk PlayerB.
- [ ] Berikan PlayerB role dengan satu permission uji.
- [ ] Matikan/offline-kan Nozeous.
- [ ] Pastikan PlayerB tetap dapat menjalankan tindakan yang memang diizinkan oleh role.
- [ ] Pastikan permission tersebut tidak memberikan hak Owner.

### 17.4 Tes integritas dan kegagalan

- [ ] Ubah satu karakter signature token pada salinan uji; validasi harus gagal.
- [ ] Uji token yang public key-nya tidak cocok; worker harus menolak build.
- [ ] Ubah gamertag member sebelum job diproses; worker harus menolak job yang sudah tidak cocok.
- [ ] Coba membuat dua job bersamaan untuk satu member; hanya satu job aktif yang boleh ada.
- [ ] Uji status member yang tidak lagi `APPROVED`; worker harus menolak.
- [ ] Uji akun yang tier-nya bukan `SUITE`; API harus menolak permintaan build.
- [ ] Pastikan download generik lama tidak lagi ditampilkan sebagai jalur unduhan Admin Suite bagi member.

### 17.5 Tes platform

- [ ] Paket BDS aktif pada BDS percobaan.
- [ ] Paket BDS tidak dipakai sebagai paket Realms.
- [ ] Paket Realms aktif pada world lokal percobaan.
- [ ] World dengan Paket Realms dapat diunggah ke Realm percobaan.
- [ ] Pemeriksaan script, capability, dan modul berjalan pada Realm aktual.
- [ ] Owner dapat mengaktifkan lisensi pada kedua platform.

Jangan membuka fitur Personal Build untuk semua member sebelum semua skenario penting di atas selesai.

---

## 18. Pemecahan masalah

| Gejala/pesan | Penyebab yang paling mungkin | Tindakan |
|---|---|---|
| `Personal build service belum dikonfigurasi` | Secret GitHub atau callback Supabase belum diisi | Periksa `ADMIN_SUITE_GITHUB_TOKEN`, `ADMIN_SUITE_GITHUB_REPOSITORY`, dan `ADMIN_SUITE_BUILD_CALLBACK_SECRET` di Supabase |
| `GitHub Actions tidak dapat dimulai` | Token tidak memiliki izin Actions, nama repo salah, workflow tidak ada di ref tersebut, atau ref salah | Periksa token pemicu workflow, owner/repo, nama workflow, dan branch/ref |
| `ADMIN_SUITE_SOURCE_REPOSITORY is not configured` | Repository variable belum dibuat | Tambahkan variable `ADMIN_SUITE_SOURCE_REPOSITORY` |
| `ADMIN_SUITE_SOURCE_TOKEN is not configured` | Secret checkout source belum dibuat | Tambahkan secret token baca repository Admin Suite |
| Checkout repository privat gagal | Token tidak punya akses ke repository, token kedaluwarsa, atau nama repository salah | Periksa izin Contents Read dan akses repository privat |
| `Could not uniquely locate AdminSuiteBP Pro` | Struktur folder source salah atau terdapat folder dengan nama yang ambigu | Atur `ADMIN_SUITE_BP_PATH` dan `ADMIN_SUITE_RP_PATH` sesuai lokasi sebenarnya |
| `Admin Suite source is not prepared for personal builds` | Repository source masih berisi source lama | Unggah patch lengkap dari paket Admin Suite Personal License |
| `Automatic embedded-license activation is missing` | `validation.js` atau `.core.js` belum menggunakan aktivasi token tertanam | Pastikan source yang di-checkout berasal dari branch/tag yang benar |
| `Owner-lock and role-independent permission checks are missing` | Patch owner-lock/permission tidak lengkap | Perbarui source privat dengan paket implementasi yang disediakan |
| `The HERA2 signature does not match...` | Private key Supabase tidak cocok dengan public key source | Periksa `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64` dan `license_public_key.js`; jangan membuat pasangan baru secara spontan |
| `The signed license owner or validity does not match...` | Gamertag di akun berbeda dari klaim token atau token tidak valid | Periksa gamertag member, data akun, dan job yang diminta |
| Upload Storage gagal | Migration belum dijalankan, service-role key salah, bucket tidak ada, atau file melebihi batas | Periksa bucket privat, secret service-role, dan ukuran ZIP (maksimal 50 MB per file) |
| Build berstatus `FAILED` | Worker berhenti pada salah satu tahap | Buka tab Actions → workflow yang gagal → periksa log langkah yang berwarna merah |
| Portal tidak menampilkan unduhan | Job belum `READY`, job expired, atau signed URL gagal dibuat | Periksa status job di Supabase dan log API; muat ulang status jika URL kedaluwarsa |
| BDS aktif tetapi Realms gagal | Modul/capability yang dipakai tidak didukung runtime Realms | Periksa log runtime, `script_eval`, dan dependensi yang masih membutuhkan `@minecraft/server-admin` |
| Owner tidak dapat mengaktifkan paket | Gamertag yang masuk tidak cocok, owner-lock sudah milik akun lain, atau token tidak valid | Cocokkan gamertag dan jangan menghapus owner-lock untuk memaksa aktivasi |
| Role tidak bekerja saat Owner offline | Role belum diberikan, nama pemain tidak cocok dengan data role, atau permission tidak terdaftar | Periksa Role Database, Player Roles, dan nama permission yang diminta modul |

### Lokasi log yang harus diperiksa

**GitHub Actions**

1. Buka repository Heradigital.
2. Pilih tab **Actions**.
3. Buka workflow **Build personalized Admin Suite**.
4. Pilih run yang menggunakan build ID terkait.
5. Buka langkah yang gagal untuk membaca pesan lengkap.

**Supabase**

- Buka Edge Function `api` pada bagian Logs.
- Periksa log request dan error pada waktu job dibuat atau status diperiksa.
- Periksa Table Editor pada `admin_suite_personal_builds` untuk melihat status job dan pesan error.
- Jangan menyalin token lisensi atau service-role key ke laporan publik.

**BDS/Realms**

- Periksa log startup/script.
- Catat versi Bedrock dan platform.
- Bedakan error manifest/dependensi dari error validasi lisensi.

---

## 19. Keamanan operasional

### 19.1 Rahasia yang tidak boleh dibagikan

Jangan pernah memasukkan nilai berikut ke repository publik, dokumentasi publik, screenshot, atau file ZIP yang didistribusikan ke member:

- Private key RSA `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64`.
- `SUPABASE_SERVICE_ROLE_KEY`.
- `ADMIN_SUITE_BUILD_CALLBACK_SECRET`.
- `ADMIN_SUITE_GITHUB_TOKEN`.
- `ADMIN_SUITE_SOURCE_TOKEN`.

Public key `license_public_key.js` boleh disertakan di addon karena memang digunakan untuk verifikasi lokal.

### 19.2 Jika token GitHub bocor

1. Cabut token yang bocor dari pengaturan GitHub.
2. Buat token pengganti dengan izin minimum.
3. Perbarui secret yang sesuai di Supabase atau GitHub.
4. Jalankan ulang build uji.
5. Jangan membuat pasangan RSA baru hanya karena token GitHub bocor.

### 19.3 Jika callback secret bocor

1. Buat callback secret acak baru.
2. Perbarui `ADMIN_SUITE_BUILD_CALLBACK_SECRET` di Supabase.
3. Perbarui secret dengan nama sama di GitHub repository Heradigital.
4. Jalankan build uji untuk memastikan callback kembali berhasil.

### 19.4 Jika private key RSA bocor

Ini insiden yang berbeda dan lebih serius. Penyerang yang memiliki private key dapat membuat token HERA2 palsu yang tanda tangannya valid terhadap public key lama.

Rotasi harus direncanakan secara terkoordinasi:

1. Siapkan private/public key baru.
2. Rencanakan masa transisi untuk dunia dan paket lama.
3. Perbarui validator agar strategi migrasi signature lama dan baru jelas.
4. Perbarui Supabase secret dan public key addon secara terkoordinasi.
5. Uji paket dan world lama sebelum memutus dukungan key lama.

Jangan hanya mengganti satu sisi key pair.

### 19.5 Batas perlindungan client-side

RSA mencegah orang membuat token lisensi baru tanpa private key. Namun, karena pemeriksaan dilakukan di dalam addon/client, seseorang yang sengaja memodifikasi atau mem-patch source addon tetap dapat mencoba menghapus pemeriksaan tersebut.

Owner binding saat ini menggunakan `player.name`, bukan XUID kriptografis atau penguncian perangkat. Untuk BDS, gunakan autentikasi Xbox Live. Jangan menganggap nama yang dikirim server offline sebagai bukti identitas yang kuat.

---

## 20. Prosedur rollback

Jika implementasi bermasalah pada produksi:

1. Nonaktifkan sementara tombol **Buat Build Personal** melalui rollback website/portal.
2. Kembalikan file `client.html` dan Edge Function `api` ke commit stabil sebelumnya.
3. Jika perubahan worker yang bermasalah, kembalikan workflow dan folder `build/admin-suite/` ke commit yang sudah diuji.
4. Jangan menghapus tabel `admin_suite_personal_builds` atau bucket Storage hanya untuk menghentikan fitur.
5. Jangan menghapus data world atau Dynamic Property milik pengguna.
6. Paket yang sudah terunduh tetap membawa token HERA2 yang sudah ditandatangani. Rollback website tidak otomatis menghapus atau mencabut token yang sudah tertanam pada paket tersebut.
7. Jika source Admin Suite perlu dikembalikan, gunakan tag source sebelumnya dan bangun paket baru setelah pipeline kembali stabil.

Rollback website tidak boleh dilakukan dengan cara mengganti private/public RSA key secara sepihak.

---

## 21. Daftar pemeriksaan akhir sebelum dibuka untuk member

### Repository dan source

- [ ] Repository Admin Suite berstatus Private.
- [ ] BP dan RP lengkap berada di repository tersebut.
- [ ] `license_embedded.js` di repository sumber masih kosong.
- [ ] Public key masih berpasangan dengan private key Supabase.
- [ ] Patch validator, owner-lock, dan permission sudah masuk ke branch/tag yang dipilih.
- [ ] Repository Heradigital memiliki worker dan workflow Personal Build.

### Supabase

- [ ] Migration `20261224_admin_suite_personal_builds.sql` berhasil dijalankan.
- [ ] Tabel `admin_suite_personal_builds` tersedia.
- [ ] Bucket `admin-suite-personal-builds` berstatus private.
- [ ] Secret HERA2 lama tetap tersedia.
- [ ] Callback secret tersedia dan sama dengan nilai di GitHub.
- [ ] GitHub token pemicu workflow valid.
- [ ] Nama repository/workflow/ref GitHub benar.
- [ ] Edge Function `api` sudah di-deploy.

### GitHub

- [ ] `HERADIGITAL_API_URL` benar.
- [ ] `ADMIN_SUITE_BUILD_CALLBACK_SECRET` sama dengan Supabase.
- [ ] `SUPABASE_URL` benar.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` benar dan hanya tersimpan sebagai secret.
- [ ] `ADMIN_SUITE_SOURCE_TOKEN` dapat membaca repository Admin Suite privat.
- [ ] `ADMIN_SUITE_SOURCE_REPOSITORY` benar.
- [ ] `ADMIN_SUITE_SOURCE_REF` menunjuk ke source yang benar.
- [ ] Path BP/RP benar jika folder tidak berada di root.
- [ ] Workflow berhasil dijalankan melalui `workflow_dispatch`.

### Uji hasil

- [ ] Member Suite dapat meminta build.
- [ ] Build menghasilkan ZIP BDS dan ZIP Realms.
- [ ] Checksum SHA-256 tersimpan.
- [ ] Gamertag yang cocok mengaktifkan lisensi otomatis.
- [ ] Gamertag berbeda tidak dapat mengaktifkan atau mengambil alih world.
- [ ] Owner offline tidak mematikan status PRO dunia.
- [ ] Role pemain lain tetap bekerja sesuai permission.
- [ ] Build BDS diuji pada BDS.
- [ ] Build Realms diuji pada Realm percobaan.

---

## 22. Ringkasan nilai konfigurasi

Gunakan tabel ini sebagai lembar pemeriksaan. Isi kolom nilai dengan data project milikmu sendiri dan simpan lembar yang sudah diisi di tempat aman. Jangan memasukkan secret asli ke dalam dokumen yang di-commit.

### Supabase Edge Function Secrets

| Nama | Harus diisi? | Keterangan |
|---|---|---|
| `HERA_LICENSE_RSA_PRIVATE_PKCS8_B64` | Ya | Private key HERA2 lama |
| `ADMIN_SUITE_BUILD_CALLBACK_SECRET` | Ya | Secret acak yang sama dengan GitHub |
| `ADMIN_SUITE_GITHUB_TOKEN` | Ya | Token untuk memicu Actions workflow |
| `ADMIN_SUITE_GITHUB_REPOSITORY` | Ya | Repository Heradigital `owner/repo` |
| `ADMIN_SUITE_GITHUB_WORKFLOW` | Disarankan | `build-admin-suite-personal.yml` |
| `ADMIN_SUITE_GITHUB_REF` | Disarankan | Branch workflow, biasanya `main` |
| `SUPABASE_URL` | Sudah ada pada project | URL project yang sama |
| `SUPABASE_SERVICE_ROLE_KEY` | Sudah ada pada project | Kunci backend Supabase |

### GitHub Repository Secrets — Heradigital

| Nama | Keterangan |
|---|---|
| `HERADIGITAL_API_URL` | URL API Supabase `/functions/v1/api` |
| `ADMIN_SUITE_BUILD_CALLBACK_SECRET` | Sama persis dengan Supabase |
| `SUPABASE_URL` | URL project Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key project |
| `ADMIN_SUITE_SOURCE_TOKEN` | Token baca repository source Admin Suite |

### GitHub Repository Variables — Heradigital

| Nama | Contoh |
|---|---|
| `ADMIN_SUITE_SOURCE_REPOSITORY` | `heraclaus/private-admin-suite` |
| `ADMIN_SUITE_SOURCE_REF` | `personal-license-1.69.13-r1` |
| `ADMIN_SUITE_BP_PATH` | `AdminSuiteBP Pro` |
| `ADMIN_SUITE_RP_PATH` | `AdminSuiteRP Pro` |

---

## 23. Batas pekerjaan yang sudah disiapkan dan yang masih membutuhkan akses akun

File implementasi menyiapkan source website, migrasi SQL, worker, workflow GitHub Actions, dan source Admin Suite untuk personal license. Pemeriksaan lokal atas sintaks serta beberapa skenario validasi telah dilakukan.

Namun, beberapa langkah hanya dapat diselesaikan pada akun milik pemilik project:

- Menjalankan migration pada database Supabase produksi.
- Mengisi Supabase Edge Function Secrets.
- Mengatur GitHub Secrets dan Repository Variables.
- Memberikan akses workflow ke repository Admin Suite privat.
- Deploy website dan Edge Function ke produksi.
- Menjalankan workflow GitHub Actions dengan akses repository yang sebenarnya.
- Menguji hasil build pada BDS dan Realm sungguhan.

Sebelum seluruh langkah akun tersebut selesai dan pengujian BDS/Realms berhasil, sistem belum boleh dianggap aktif untuk distribusi member secara luas.

**Hasil akhir yang diharapkan:** member yang memenuhi syarat cukup menekan satu tombol unduh. Heradigital membuat paket BDS dan Realms khusus gamertag miliknya. Setelah paket dipasang, Admin Suite memverifikasi HERA2 secara lokal dan mengaktifkan lisensi otomatis ketika pemilik yang benar masuk ke world.
