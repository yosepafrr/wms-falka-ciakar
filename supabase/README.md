# Pengembangan Supabase

## Akses tim dan login CLI

| Kebutuhan developer                                         | Akses yang diperlukan                                                                                                                  |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Menjalankan frontend dengan Supabase Cloud Development      | URL dan publishable key Development di `.env.local`, serta akun uji WMS untuk masuk ke aplikasi.                                       |
| Menjalankan Supabase lokal dengan Docker                    | Supabase CLI dari dependensi proyek dan runtime Docker. Login CLI ke Supabase Cloud tidak diperlukan.                                  |
| Membuka Dashboard atau mengelola proyek cloud dari terminal | Akun Supabase pribadi, undangan ke proyek atau organisasi tim, dan izin sesuai tugas. Gunakan `supabase login` jika bekerja lewat CLI. |

Pengelola mengundang developer melalui **Team Settings** di organisasi Supabase. Beri akses hanya sesuai kebutuhan dan batasi ke Development jika paket mendukung akses per proyek. Jika organisasi yang sama juga memuat Production dan paket hanya mendukung akses tingkat organisasi, developer yang hanya perlu menjalankan frontend cukup diberi URL, publishable key, dan akun uji WMS Development. [Pengaturan akses tim Supabase](https://supabase.com/docs/guides/platform/access-control)

Setelah undangan diterima, developer yang perlu CLI cloud menjalankan perintah berikut dari akar repository.

```powershell
corepack pnpm exec supabase login
corepack pnpm exec supabase projects list
```

Masuk dengan akun Supabase sendiri, lalu pastikan proyek Development terlihat. Akun Supabase untuk mengelola proyek dan akun WMS untuk menguji aplikasi punya akses terpisah. Simpan token CLI pribadi, kata sandi, service-role key, dan secret marketplace di luar Git dan file frontend. [Dokumentasi autentikasi CLI](https://supabase.com/docs/reference/cli/introduction)

## Menjalankan secara lokal

1. Jalankan `corepack pnpm install --frozen-lockfile` dari akar proyek.
2. Dengan Docker atau runtime kompatibel aktif, jalankan `corepack pnpm exec supabase start`. Catat URL API lokal dan **Publishable key** yang diawali `sb_publishable_`.
3. Salin `.env.example` ke `.env.local`. Isi `VITE_SUPABASE_URL` dengan URL API lokal dan `VITE_SUPABASE_PUBLISHABLE_KEY` dengan publishable key. Jalankan `corepack pnpm dev` atau mulai ulang Vite jika sudah berjalan.
4. Buka Supabase Studio di `http://127.0.0.1:54323`. Dari **Authentication → Users**, buat akun uji email dan kata sandi yang sudah dikonfirmasi. Salin UUID akun itu.
5. Dari **Table Editor → profiles**, temukan baris Guest yang dibuat otomatis untuk UUID tersebut. Ubah `role` ke `warehouse_admin` untuk menguji daftar pesanan atau ke `owner` untuk menguji kelola produk dan toko.

Supabase Auth mengelola sesi pengguna melalui SDK di browser. Konfigurasi Vite hanya memuat URL dan publishable key. Simpan kunci rahasia dan kredensial administrasi di luar frontend dan Git.

Untuk menguji pendaftaran, pilih **Daftar akun** di halaman masuk. Buka email konfirmasi melalui layanan penampung email lokal yang URL-nya dicetak oleh `supabase status`. Klik tautannya, lalu masuk menggunakan email dan kata sandi tadi. Pastikan WMS menampilkan halaman sambutan Guest. Jika stack sudah berjalan saat konfigurasi Auth berubah, mulai ulang stack lokal terlebih dahulu.

## Migrasi, seed, dan pemeriksaan akses

- Buat file migrasi dengan `corepack pnpm exec supabase migration new nama_perubahan`. Simpan semua perubahan skema melalui file dalam `supabase/migrations/`.
- Untuk menerapkan ulang migrasi dan `supabase/seed.sql`, jalankan `corepack pnpm exec supabase db reset` pada stack lokal. Perintah ini menghapus data lokal, termasuk akun uji. Buat ulang akun melalui Studio jika perlu.
- Jalankan `corepack pnpm db:test` pada stack lokal. Tes membuat tiga akun sementara dan memeriksa penolakan bagi peran anonim, pembacaan profil sendiri, isolasi antar akun, serta penolakan penambahan dan perubahan profil oleh pengguna. Transaksi tes dibatalkan pada akhir eksekusi.
- `supabase db query --file` menolak file berisi banyak perintah. Jalankan file tes lain dengan `psql` di container database lokal, misalnya `Get-Content supabase/tests/production-queue.sql -Raw | docker exec -i supabase_db_wms-falka-ciakar psql -U postgres -v ON_ERROR_STOP=1`. Kode keluar selain 0 berarti tes gagal.
- Jika `supabase start` gagal mengunduh image `postgrest` dengan versi dari proyek tertaut, ganti nama `supabase/.temp/rest-version` lalu ulangi. Folder `.temp` tidak masuk Git.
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

Isi `.env.local` dengan URL HTTPS dan publishable key proyek development. Untuk menghasilkan tipe dari skema tersebut, gunakan `corepack pnpm exec supabase gen types --schema public --remote=<ref-development>`. Jalankan reset dan tes fixture SQL pada stack lokal.

### Mengaktifkan pendaftaran melalui email

Terapkan pengaturan berikut pada masing-masing proyek cloud setelah pengaturan lingkungan tersebut disetujui.

1. Di Supabase Authentication, aktifkan **Allow new users to sign up**, provider **Email**, dan **Confirm email**. Tetapkan panjang minimum kata sandi 8 karakter atau lebih dan pertahankan login anonim nonaktif.
2. Di **URL Configuration**, tetapkan **Site URL** ke alamat utama frontend untuk lingkungan tersebut. Tambahkan URL lengkap dengan path `/auth/confirm-email` ke **Redirect URLs**. Untuk Development yang diakses dari Vite, tambahkan `http://localhost:5173/auth/confirm-email` atau `http://127.0.0.1:5173/auth/confirm-email` sesuai alamat yang digunakan. Untuk Production, gunakan URL HTTPS frontend Production dengan path yang sama.
3. Gunakan template konfirmasi pendaftaran dengan tautan `{{ .ConfirmationURL }}`. Konfigurasikan SMTP khusus agar Supabase dapat mengirim email ke pengguna di luar anggota tim proyek. [Template email](https://supabase.com/docs/guides/auth/auth-email-templates) · [SMTP Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
4. Uji pendaftaran, konfirmasi email, login, dan tampilan Guest pada Development. Super Admin dapat menetapkan role operasional melalui **Kelola Pengguna** sesuai kebutuhan.

### Mengaktifkan masuk dan daftar melalui Google

Siapkan Development lebih dulu. Gunakan kredensial OAuth terpisah untuk Production agar pengaturan dan akses uji tidak memengaruhi pengguna aktif.

1. Di Google Cloud Console, siapkan layar persetujuan dan buat **OAuth Client ID** bertipe **Web application**. Jika aplikasi OAuth berstatus **Testing**, tambahkan akun yang akan menguji ke daftar **Test users** jika diperlukan.
2. Di Google Cloud, tambahkan alamat dasar frontend sebagai **Authorized JavaScript origins** dan salin URL callback dari provider **Google** di Supabase ke **Authorized redirect URIs**. Untuk proyek cloud, bentuk callback-nya `https://<project-ref>.supabase.co/auth/v1/callback`. [Panduan Supabase untuk Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. Di proyek Supabase yang sama, aktifkan provider **Google** dan isi **Client ID** serta **Client Secret** dari Google. Simpan Client Secret di pengaturan provider Supabase.
4. Pada **Authentication → URL Configuration → Redirect URLs**, tambahkan alamat lengkap WMS dengan path `/auth/google`. Untuk Vite, pilih `http://localhost:5173/auth/google` atau `http://127.0.0.1:5173/auth/google` sesuai alamat yang dibuka. Untuk Production, pakai alamat HTTPS frontend Production dengan path yang sama. [Pengaturan Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
5. Pastikan pendaftaran pengguna baru diizinkan. Uji **Lanjutkan dengan Google** dari halaman Masuk dan Daftar. Akun baru harus sampai ke halaman Guest. Uji juga akun lama yang sudah tertaut dan skenario pengguna membatalkan persetujuan Google.

WMS menggunakan OAuth dengan PKCE. Selesaikan alur di browser dan alamat WMS yang sama dengan tempat proses dimulai. Migrasi role WMS-002 yang sudah ada menetapkan profil akun baru sebagai `guest`.

## Menyiapkan Super Admin per lingkungan

1. Untuk lingkungan cloud yang telah disetujui, deploy revisi Edge Function `marketplace-authorization` sebelum menjalankan migrasi role. Revisi ini sudah menerima Owner di skema lama dan menolak akses marketplace bagi Guest setelah migrasi.
2. Terapkan migrasi role sesuai urutan timestamp. Role yang sudah ada dipertahankan. Akun baru serta akun lama yang belum memiliki profil mendapat role `guest`.
3. Di proyek yang sama, cocokkan UUID akun yang ditunjuk pada **Authentication → Users**. Dari **Table Editor → profiles**, ubah role baris UUID tersebut menjadi `super_admin`. Lakukan langkah ini per lingkungan.
4. Uji login, perubahan role akun lain di **Kelola Pengguna**, dan penolakan akses API untuk role lain. Jalankan `corepack pnpm exec supabase db query --file supabase/tests/user-management.sql` pada stack lokal untuk menguji kebijakan database.

Super Admin dapat mengubah role akun lain melalui WMS. Untuk pemulihan dari penghapusan akun melalui Dashboard Supabase, pengelola proyek dapat menetapkan ulang Super Admin dengan prosedur UUID di atas.
