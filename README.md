# WMS Falka Ciakar

WMS Falka Ciakar membantu admin gudang melihat pesanan marketplace, memeriksa ketersediaan barang, dan menyiapkan rekap kebutuhan untuk operasional. Tablet portrait dan landscape menjadi target utama. Integrasi yang direncanakan mencakup Shopee dan TikTok Shop.

## Mulai dari sini

| Kebutuhan | Dokumen |
| --- | --- |
| Panduan kerja tim, Codex, dan Claude Code | [AGENTS.md](AGENTS.md) · [CLAUDE.md](CLAUDE.md) |
| Pengguna, tujuan, dan batas ruang lingkup | [Konteks proyek](docs/PROJECT_CONTEXT.md) |
| Tablet, token warna, dan komponen | [Sistem desain](docs/DESIGN_SYSTEM.md) |
| Frontend, backend, dan integrasi | [Arsitektur](docs/ARCHITECTURE.md) |
| Penamaan, verifikasi, dan review | [Standar kode](docs/CODING_STANDARDS.md) |
| Alur kerja gudang dan pertanyaan terbuka | [Aturan bisnis](docs/BUSINESS_RULES.md) |
| Migrasi, akses, dan model data | [Database](docs/DATABASE.md) |
| Penyiapan Auth, akun uji, dan migrasi lokal | [Pengembangan Supabase](supabase/README.md) |
| Instalasi PWA, preview, dan hosting | [PWA dan Cloudflare Workers](docs/DEPLOYMENT.md) |
| Otorisasi toko dan webhook pesanan | [Penerimaan pesanan marketplace](docs/MARKETPLACE.md) |
| Keputusan tim dan usulan | [Log keputusan](docs/DECISIONS.md) |
| Pengajuan perubahan | [Template pull request](.github/pull_request_template.md) |

## Pengembangan lokal

1. Dari root repository aplikasi, cek versi Node.js dan pnpm di `package.json`, konfigurasi versi, atau CI. Gunakan versi yang ditetapkan repository dan pertahankan `pnpm-lock.yaml`.
2. Jika repository menyediakan `.env.example`, salin ke `.env.local`. Isi URL dan publishable key dari proyek Supabase Cloud pengembangan yang ditetapkan tim. Cocokkan nama variabel dengan konfigurasi yang dipakai kode.
3. Jika `package.json` sudah menyediakan skrip Vite berikut, gunakan perintah ini dari root.

   ```sh
   pnpm install
   pnpm dev
   ```

4. Buka alamat yang dicetak server. Gunakan akun dan data uji. Jika proyek memakai port 5173 dan tablet mengakses dari jaringan lokal tepercaya, jalankan `pnpm dev --host 0.0.0.0` dan buka alamat IP komputer beserta port yang tercetak. Uji pemasangan PWA dan service worker melalui preview HTTPS.
5. Docker opsional. Pengembangan frontend dapat memakai Supabase Cloud pengembangan tanpa Docker. Untuk menjalankan Supabase lokal, gunakan Supabase CLI dan runtime yang kompatibel dengan Docker. Jalankan `supabase start` dari root jika CLI dan konfigurasi lokal sudah tersedia. [Panduan Supabase lokal](https://supabase.com/docs/guides/local-development)

## Konfigurasi lingkungan

| Pemakaian | Lokasi | Nama awal yang perlu dicocokkan dengan kode |
| --- | --- | --- |
| Frontend lokal | `.env.local` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Frontend preview atau production | Variabel build Cloudflare Workers | Variabel publik yang sama dengan nilai sesuai lingkungan |
| Edge Functions lokal | File privat yang diteruskan ke CLI dengan `--env-file` | Nama kredensial sesuai fungsi |
| Edge Functions di cloud | Secrets proyek Supabase | Contoh `SHOPEE_PARTNER_KEY`, `TIKTOK_APP_SECRET` |

Nilai `VITE_*` masuk ke hasil build yang dapat dibaca browser. Simpan kunci istimewa Supabase, secret marketplace, dan token toko di backend. Commit file contoh dengan placeholder saja. [Panduan variabel Vite](https://vite.dev/guide/env-and-mode)

## Build dan deployment

- Untuk aplikasi Vite dengan konfigurasi standar, gunakan `pnpm build` dan sajikan `dist` melalui Workers Static Assets. Cocokkan perintah dan output dengan `package.json` serta konfigurasi Vite. Uji login, refresh URL rute internal, dan pemasangan PWA pada preview HTTPS. [Konfigurasi build Cloudflare Workers](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
- Tinjau migrasi, Edge Functions, Auth, dan Cron pada lingkungan pengembangan sebelum deployment production. Tentukan urutan rilis yang menjaga kompatibilitas frontend dengan skema dan fungsi.

## Status dokumen

Panduan ini disusun dari konteks perencanaan FineSheet dan arahan tim. Repository aplikasi belum diperiksa. Nama variabel, skrip, jalur folder, lingkungan deployment, dan contoh entitas perlu dicocokkan saat dokumen dipasang. Jika file di path yang sama sudah ada, gabungkan isinya melalui review Git sebelum menggantinya.
