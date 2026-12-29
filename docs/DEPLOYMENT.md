# PWA dan Cloudflare Workers

## Menguji build secara lokal

1. Isi `.env.local` dengan URL dan publishable key Supabase pengembangan sesuai [panduan Supabase](../supabase/README.md).
2. Jalankan `corepack pnpm install --frozen-lockfile`, `corepack pnpm build`, lalu `corepack pnpm preview`. Gunakan alamat loopback yang dicetak Vite untuk menguji service worker. Gunakan HTTPS untuk menguji dari perangkat lain.
3. Buka `/login` langsung dari bilah alamat, uji login dan muat ulang, lalu instal melalui kontrol browser. Di iOS atau iPadOS gunakan menu Bagikan di Safari untuk menambahkan aplikasi ke Layar Utama. Nama kontrol bisa berbeda antarversi browser. [Panduan instalasi aplikasi web](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing)
4. Setelah service worker aktif, putuskan koneksi. Tab yang masih terbuka menampilkan status koneksi. Navigasi saat offline menampilkan halaman **Koneksi terputus**. Sambungkan kembali dan pilih **Coba lagi**.
5. Saat build baru tersedia, buka kembali tab atau aplikasi. Pilih **Muat ulang aplikasi** pada pemberitahuan pembaruan ketika pekerjaan sudah tersimpan.

Untuk menguji rute dan header Cloudflare, jalankan `corepack pnpm dlx wrangler@4.171.1 dev` setelah build. Untuk memeriksa konfigurasi deployment secara lokal, jalankan `corepack pnpm dlx wrangler@4.171.1 deploy --dry-run`. [Panduan aset statis Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/)

## Menyiapkan proyek di Cloudflare Workers

Hubungkan repository GitHub di **Workers & Pages → Create application → From Git repository**. Gunakan pengaturan berikut setelah deployment disetujui.

| Pengaturan        | Nilai                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Nama Worker       | `wms-falka-ciakar`, sesuai `wrangler.jsonc`                                                                   |
| Cabang production | `main`                                                                                                        |
| Cabang preview    | Aktifkan **Enable Preview builds** untuk cabang yang diuji                                                    |
| Direktori root    | Akar repositori                                                                                               |
| Perintah build    | `pnpm run build`                                                                                              |
| Perintah deploy   | `npx wrangler deploy`                                                                                         |
| Perintah preview  | `npx wrangler preview`                                                                                        |
| Direktori aset    | `dist`, dibaca Wrangler dari `wrangler.jsonc`                                                                 |
| Variabel Vite     | `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` sesuai lingkungan. Preview memakai Cloud Development. |

Workers Builds menginstal dependensi pnpm dari lockfile sebelum menjalankan perintah build. Masukkan URL dan publishable key Supabase di **Settings → Build → Build variables and secrets** atau pada formulir build awal. Untuk pengujian pertama gunakan proyek Supabase Development. Verifikasi nilai yang digunakan setiap build sebelum menghubungkan aplikasi ke Supabase production. [Pengaturan Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

Workers Static Assets menyajikan `index.html` saat browser membuka rute React seperti `/login` langsung. `_headers` meminta validasi ulang untuk `sw.js`, `push-sw.js`, dan manifest. Berkas Vite dengan nama berhash di `/assets/` dapat disimpan lebih lama di cache HTTP. Setelah deployment, uji login dan muat ulang rute internal dari URL HTTPS. [Perilaku fallback SPA](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) · [Header aset statis Workers](https://developers.cloudflare.com/workers/static-assets/headers/)

## Menyiapkan Pages lewat GitHub Actions

Gunakan proyek Pages Direct Upload `wms-falka-ciakar` yang melayani `wms-falka-ciakar-pages.pages.dev`. Untuk memeriksa nama yang dipakai pada argumen `--project-name`, jalankan `npx --yes wrangler@4.171.1 pages project list` dan lihat kolom **Project Name**. [Panduan Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)

Buka **Settings → Secrets and variables → Actions → Secrets** pada repositori GitHub. Simpan nilai berikut dengan **New repository secret** sebelum mengirim workflow ke `main`.

| Nama                            | Jenis di GitHub | Nilai                                                                                        |
| ------------------------------- | --------------- | -------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`         | Secret          | Account ID tempat proyek Pages dibuat.                                                       |
| `CLOUDFLARE_API_TOKEN`          | Secret          | Token dengan izin **Account → Cloudflare Pages → Edit**, dibatasi ke akun Cloudflare proyek. |
| `VITE_SUPABASE_URL`             | Secret          | URL dasar HTTPS proyek Supabase. Gunakan Development untuk pengujian awal.                   |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Secret          | Publishable key `sb_publishable_` dari proyek yang sama.                                     |
| `VITE_VAPID_PUBLIC_KEY`         | Secret          | Opsional. Kunci publik VAPID untuk notifikasi saat aplikasi ditutup.                         |

Semua nilai `VITE_*` masuk ke aset frontend yang dapat dibaca browser. Simpan hanya URL proyek, publishable key, dan kunci publik VAPID di kolom itu.

[Workflow Pages](../.github/workflows/deploy-pages.yml) berjalan saat ada push ke `main` dan dapat dijalankan manual dari tab **Actions** pada branch tersebut. Workflow memasang dependensi dari lockfile, menjalankan lint dan build yang mencakup pengecekan TypeScript, lalu mengunggah `dist` ke Pages. Wrangler dijalankan dari direktori sementara agar konfigurasi Worker di akar repositori tidak dipakai untuk Pages. [Panduan Cloudflare Pages dengan GitHub Actions](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)

Setelah deployment pertama berhasil, tambahkan `wms.finesheet.id` di **Custom domains** pada proyek Pages. Buat CNAME bernama `wms` di Biznet dengan target `.pages.dev` yang ditampilkan Cloudflare. Tunggu status **Active**, lalu uji login dari URL baru. [Panduan subdomain Pages](https://developers.cloudflare.com/pages/configuration/custom-domains/#add-a-custom-subdomain)

## Cetak Falka untuk Android

1. Di Development, terapkan migrasi `20261228160000_print_transfer.sql` dan pastikan Cron `wms-print-cleanup` aktif. Deploy `print-transfer` dengan `--use-api --no-verify-jwt` sesuai konfigurasi Supabase. Fungsi memeriksa sesi dan role untuk unggahan. Pengambilan hanya mengembalikan berkas terenkripsi sekali pakai.
2. Pasang APK 0.2 dari folder `android-print` di tablet. Untuk build lokal, jalankan `powershell.exe -NoProfile -ExecutionPolicy Bypass -File android-print/build.ps1`. Skrip memakai JDK 17, Android SDK 35 dan Build Tools 35 di `node_modules/.android-tools`, serta kunci uji lokal. Hasil build berada di `node_modules/.android-tools/build/Cetak-Falka.apk`.
3. Buka WMS Development di Android dengan koneksi internet. Pilih **Cetak label** atau **Buka** pada panel cetak massal. Jika browser tidak membuka aplikasi, pilih **Buka dokumen label**. Batas pengiriman 8 MiB dan 100 halaman. Untuk dokumen lebih besar, bagi menjadi beberapa kelompok.
4. Periksa rotasi, urutan halaman dan kedua pilihan warna. XP-420B mencetak hitam putih. **Warna asli** menampilkan warna PDF dan memakai gradasi untuk printer termal. Periksa barcode dan hasil cetak sebelum rilis.
5. Setelah persetujuan rilis, terapkan migrasi dan fungsi di Production sebelum menerbitkan frontend. APK dan kunci penandatanganan dikelola terpisah.

## Batas cache service worker

Precache mencakup CSS build, ikon tab, manifest, suara notifikasi, dan halaman offline statis. Modul JavaScript memakai cache HTTP dengan validasi ulang. Saat modul gagal dimuat, WMS membersihkan respons HTML yang tersimpan sebagai JavaScript di cache Workbox sebelum mencoba muat ulang. Navigasi mengambil halaman dari jaringan. Workbox menampilkan halaman offline saat permintaan navigasi gagal karena jaringan. Permintaan API, respons autentikasi, profil, dan data pesanan berjalan melalui jaringan dan berada di luar Cache Storage service worker.

`public/push-sw.js` diimpor oleh service worker untuk menampilkan notifikasi pesanan dan membuka pesanan saat notifikasi diklik. Lihat [penyiapan VAPID](MARKETPLACE.md#notifikasi-saat-aplikasi-ditutup).

Cloudflare Pages memvalidasi ulang aset di /assets/ dan memakai assets/404.html untuk berkas yang hilang. Jika modul halaman gagal dimuat saat online, WMS mencoba muat ulang sekali per rute dalam satu menit.
