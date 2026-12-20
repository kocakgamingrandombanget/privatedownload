# Fintar Gateway Setup (Legacy Sandbox Guide)

Panduan Sandbox ini dipertahankan untuk referensi historis. Integrasi terbaru mendukung Fintar Live dan Sandbox dengan signing secret terpisah.

Gunakan panduan utama berikut untuk instalasi dan konfigurasi saat ini:

- `FINTAR_LIVE_AND_SANDBOX_SETUP.md`
- Migration: `supabase/migrations/20261220_z_fintar_live_gateway.sql`

Mode checkout baru tetap default ke Sandbox sampai `FINTAR_ACTIVE_MODE=live` disetel secara eksplisit di Supabase Secrets. Jangan pernah memasukkan API key ke frontend atau repository.
