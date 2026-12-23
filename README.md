# WMS FALKA CIAKAR

WMS FALKA CIAKAR membantu admin gudang melihat pesanan marketplace, memeriksa ketersediaan barang, dan menyiapkan rekap kebutuhan untuk operasional. Tablet portrait dan landscape menjadi target utama. Integrasi yang direncanakan mencakup Shopee dan TikTok Shop.

## Mulai dari sini

| Kebutuhan                                   | Dokumen                                                   |
| ------------------------------------------- | --------------------------------------------------------- |
| Panduan kerja tim, Codex, dan Claude Code   | [AGENTS.md](AGENTS.md) · [CLAUDE.md](CLAUDE.md)           |
| Pengguna, tujuan, dan batas ruang lingkup   | [Konteks proyek](docs/PROJECT_CONTEXT.md)                 |
| Tablet, token warna, dan komponen           | [Sistem desain](docs/DESIGN_SYSTEM.md)                    |
| Frontend, backend, dan integrasi            | [Arsitektur](docs/ARCHITECTURE.md)                        |
| Penamaan, verifikasi, dan review            | [Standar kode](docs/CODING_STANDARDS.md)                  |
| Alur kerja gudang dan pertanyaan terbuka    | [Aturan bisnis](docs/BUSINESS_RULES.md)                   |
| Migrasi, akses, dan model data              | [Database](docs/DATABASE.md)                              |
| Penyiapan Auth, akun uji, dan migrasi lokal | [Pengembangan Supabase](supabase/README.md)               |
| Instalasi PWA, preview, dan hosting         | [PWA dan Cloudflare Workers](docs/DEPLOYMENT.md)          |
| Otorisasi toko dan webhook pesanan          | [Penerimaan pesanan marketplace](docs/MARKETPLACE.md)     |
| Keputusan tim dan usulan                    | [Log keputusan](docs/DECISIONS.md)                        |
| Pengajuan perubahan                         | [Template pull request](.github/pull_request_template.md) |

## Pengembangan lokal

### Pertama kali membuka proyek

1. Terima undangan GitHub untuk repository WMS. Siapkan **Git**, **Node.js 22.13 atau lebih baru dalam seri 22** (sama dengan seri Node di CI), dan **Corepack**. Jalankan `git --version`, `node --version`, dan `corepack --version` untuk mengecek instalasi. Corepack memakai versi pnpm dari `package.json`. [Panduan Corepack](https://github.com/nodejs/corepack#how-to-install)
2. Clone repository dan pasang dependensi dari PowerShell.

   ```powershell
   git clone https://github.com/yosepafrr/wms-falka-ciakar.git
   cd wms-falka-ciakar
   corepack pnpm install --frozen-lockfile
   Copy-Item .env.example .env.local
   ```

3. Isi `.env.local` dengan URL dan **publishable key Supabase Development**. Minta kedua nilai itu ke pengelola proyek atau salin dari Supabase Dashboard Development jika sudah diundang. [Panduan akses Supabase](supabase/README.md#akses-tim-dan-login-cli)

   ```dotenv
   VITE_SUPABASE_URL=https://ngbkgotiwvhalbstvarc.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_GANTI_DENGAN_KEY_DEVELOPMENT
   ```

4. Jalankan `corepack pnpm dev` dan buka alamat yang dicetak Vite, biasanya `http://localhost:5173`. Masuk dengan akun uji WMS Development milik sendiri. Jika baru mendaftar dan masih berstatus Guest, minta Super Admin Development memberi role sesuai tugas. Mulai ulang Vite setelah mengubah `.env.local`.
5. Baca [AGENTS.md](AGENTS.md) dan [backlog](docs/BACKLOG.md), ambil ID tugas, lalu buat branch tugas dari cabang integrasi yang disepakati tim. Sebelum membuka PR, jalankan `corepack pnpm lint`, `corepack pnpm typecheck`, dan `corepack pnpm build`. Tambahkan pengujian sesuai perubahan dan gunakan [template PR](.github/pull_request_template.md). Push ke `main` memicu deployment frontend Production.

### Memeriksa data Production dari localhost

Gunakan koneksi Production hanya untuk pemeriksaan tampilan dan pembacaan data. Jalankan pengujian yang menulis data, memicu sinkronisasi, atau mengubah produk, pesanan, maupun pengaturan toko di lingkungan Development dan toko sandbox. [Aturan akses Production](AGENTS.md#akses-production-saat-pengembangan)

### Kapan perlu login Supabase?

Untuk menjalankan frontend lokal dengan Supabase Development, cukup siapkan `.env.local` dan akun uji WMS. Login Supabase CLI hanya diperlukan jika developer memakai terminal untuk mengelola proyek cloud, misalnya memeriksa riwayat migrasi jarak jauh atau menerapkan migrasi yang disetujui. Gunakan akun Supabase pribadi yang sudah diundang. [Cara mengundang dan login CLI](supabase/README.md#akses-tim-dan-login-cli)

Docker opsional. Untuk menguji migrasi, RLS, atau database secara terisolasi, ikuti [cara menjalankan Supabase lokal](supabase/README.md#menjalankan-secara-lokal). Untuk menguji UI di tablet pada jaringan lokal tepercaya, jalankan `corepack pnpm dev --host 0.0.0.0` dan buka IP komputer dengan port yang dicetak Vite.

## Konfigurasi lingkungan

| Pemakaian               | Lokasi                                                 | Variabel                                             |
| ----------------------- | ------------------------------------------------------ | ---------------------------------------------------- |
| Frontend lokal          | `.env.local`                                           | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Build Production        | GitHub Actions Secrets                                 | Kedua variabel Vite dengan nilai Supabase Production |
| Edge Functions lokal    | File privat yang diteruskan ke CLI dengan `--env-file` | Nama kredensial sesuai fungsi                        |
| Edge Functions di cloud | Secrets proyek Supabase                                | Contoh `SHOPEE_PARTNER_KEY`, `TIKTOK_APP_SECRET`     |

Nilai `VITE_*` masuk ke hasil build yang dapat dibaca browser. Simpan kunci istimewa Supabase, secret marketplace, dan token toko di backend. Commit file contoh dengan placeholder saja. [Panduan variabel Vite](https://vite.dev/guide/env-and-mode)

## Build dan deployment

- Workflow GitHub Actions membangun frontend dengan `corepack pnpm build` dari `main` dan menerbitkan `dist` ke Cloudflare Pages. Uji login, refresh URL rute internal, dan pemasangan PWA melalui preview HTTPS. [Workflow deployment](.github/workflows/deploy-pages.yml)
- Deploy Edge Functions, terapkan migrasi, atau ubah pengaturan Auth dan Cron secara terpisah sesuai perubahan dan setelah disetujui. Uji di Development dan tentukan urutan rilis agar frontend tetap kompatibel dengan skema dan fungsi. [Pengembangan Supabase](supabase/README.md)
