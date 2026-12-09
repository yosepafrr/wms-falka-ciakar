# Pengembangan Supabase

## Menjalankan secara lokal

1. Jalankan `corepack pnpm install --frozen-lockfile` dari akar proyek.
2. Dengan Docker atau runtime kompatibel aktif, jalankan `corepack pnpm exec supabase start`. Catat URL API lokal dan **Publishable key** yang diawali `sb_publishable_`.
3. Salin `.env.example` ke `.env.local`. Isi `VITE_SUPABASE_URL` dengan URL API lokal dan `VITE_SUPABASE_PUBLISHABLE_KEY` dengan publishable key. Jalankan `corepack pnpm dev` atau mulai ulang Vite jika sudah berjalan.
4. Buka Supabase Studio di `http://127.0.0.1:54323`. Dari **Authentication → Users**, buat akun uji email dan kata sandi yang sudah dikonfirmasi. Salin UUID akun itu.
5. Dari **Table Editor → profiles**, temukan baris Guest yang dibuat otomatis untuk UUID tersebut. Ubah `role` ke `warehouse_admin` untuk menguji daftar pesanan atau ke `owner` untuk menguji kelola produk dan toko.

Supabase Auth mengelola sesi pengguna melalui SDK di browser. Konfigurasi Vite hanya memuat URL dan publishable key. Simpan kunci rahasia dan kredensial administrasi di luar frontend dan Git.

## Migrasi, seed, dan pemeriksaan akses

- Buat file migrasi dengan `corepack pnpm exec supabase migration new nama_perubahan`. Simpan semua perubahan skema melalui file dalam `supabase/migrations/`.
- Untuk menerapkan ulang migrasi dan `supabase/seed.sql`, jalankan `corepack pnpm exec supabase db reset` pada stack lokal. Perintah ini menghapus data lokal, termasuk akun uji. Buat ulang akun melalui Studio jika perlu.
- Jalankan `corepack pnpm db:test` pada stack lokal. Tes membuat tiga akun sementara dan memeriksa penolakan bagi peran anonim, pembacaan profil sendiri, isolasi antar akun, serta penolakan penambahan dan perubahan profil oleh pengguna. Transaksi tes dibatalkan pada akhir eksekusi.
- Setelah perubahan skema, perbarui `src/lib/supabase/database.types.ts` dengan hasil CLI. Jalankan blok berikut di PowerShell dari akar proyek. Berkas lama hanya ditimpa jika pembuatan tipe berhasil.

  ```powershell
  $databaseTypes = corepack pnpm exec supabase gen types --schema public
  if ($LASTEXITCODE -eq 0 -and $databaseTypes) {
    $databaseTypes | Set-Content -Encoding utf8 src/lib/supabase/database.types.ts
    corepack pnpm exec prettier --write src/lib/supabase/database.types.ts
  }
  ```

## Supabase Cloud Development

Gunakan proyek Supabase yang dikhususkan untuk pengembangan. Setelah perubahan cloud disetujui, pengelola dapat menautkan proyek development dengan `corepack pnpm exec supabase link --project-ref <ref-development>` dan menerapkan migrasi dengan `corepack pnpm exec supabase db push --remote`. Periksa tujuan yang dicetak CLI sebelum mengonfirmasi.

Di pengaturan Auth proyek development, nonaktifkan pendaftaran publik dan login anonim, lalu buat akun uji melalui Dashboard Supabase seperti langkah lokal. Isi `.env.local` dengan URL HTTPS dan publishable key proyek development. Untuk menghasilkan tipe dari skema tersebut, gunakan `corepack pnpm exec supabase gen types --schema public --remote=<ref-development>`. Jalankan reset dan tes fixture SQL pada stack lokal.

## Menyiapkan Super Admin per lingkungan

1. Untuk lingkungan cloud yang telah disetujui, deploy revisi Edge Function `marketplace-authorization` sebelum menjalankan migrasi role. Revisi ini sudah menerima Owner di skema lama dan menolak akses marketplace bagi Guest setelah migrasi.
2. Terapkan migrasi role sesuai urutan timestamp. Role yang sudah ada dipertahankan. Akun baru serta akun lama yang belum memiliki profil mendapat role `guest`.
3. Di proyek yang sama, cocokkan UUID akun yang ditunjuk pada **Authentication → Users**. Dari **Table Editor → profiles**, ubah role baris UUID tersebut menjadi `super_admin`. Lakukan langkah ini per lingkungan.
4. Uji login, perubahan role akun lain di **Kelola Pengguna**, dan penolakan akses API untuk role lain. Jalankan `corepack pnpm exec supabase db query --file supabase/tests/user-management.sql` pada stack lokal untuk menguji kebijakan database.

Super Admin dapat mengubah role akun lain melalui WMS. Untuk pemulihan dari penghapusan akun melalui Dashboard Supabase, pengelola proyek dapat menetapkan ulang Super Admin dengan prosedur UUID di atas.
