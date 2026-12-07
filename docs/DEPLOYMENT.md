# PWA dan Cloudflare Pages

## Menguji build secara lokal

1. Isi `.env.local` dengan URL dan publishable key Supabase pengembangan sesuai [panduan Supabase](../supabase/README.md).
2. Jalankan `corepack pnpm install --frozen-lockfile`, `corepack pnpm build`, lalu `corepack pnpm preview`. Gunakan alamat loopback yang dicetak Vite untuk menguji service worker. Gunakan HTTPS untuk menguji dari perangkat lain.
3. Buka `/login` langsung dari bilah alamat, uji login dan muat ulang, lalu instal melalui kontrol browser. Di iOS atau iPadOS gunakan menu Bagikan di Safari untuk menambahkan aplikasi ke Layar Utama. Nama kontrol bisa berbeda antarversi browser. [Panduan instalasi aplikasi web](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing)
4. Setelah service worker aktif, putuskan koneksi. Tab yang masih terbuka menampilkan status koneksi. Navigasi saat offline menampilkan halaman **Koneksi terputus**. Sambungkan kembali dan pilih **Coba lagi**.
5. Saat build baru tersedia, buka kembali tab atau aplikasi. Pilih **Muat ulang aplikasi** pada pemberitahuan pembaruan ketika pekerjaan sudah tersimpan.

Untuk menguji aturan Cloudflare Pages termasuk header layanan, jalankan `corepack pnpm dlx wrangler@4.171.0 pages dev` setelah build. Wrangler membaca direktori `dist` dari `wrangler.jsonc`. [Dokumentasi preview lokal Cloudflare Pages](https://developers.cloudflare.com/pages/functions/local-development/)

## Menyiapkan proyek di Cloudflare Pages

Gunakan pengaturan berikut setelah deployment disetujui.

| Pengaturan            | Nilai                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| Nama proyek Pages     | `wms-falka-ciakar` dari `wrangler.jsonc`, sesuaikan jika tim sudah memiliki nama proyek.                      |
| Cabang production     | `main`                                                                                                        |
| Cabang preview        | `develop` dan cabang fitur yang dipilih tim                                                                   |
| Direktori root        | Akar repositori                                                                                               |
| Perintah build        | `pnpm install --frozen-lockfile && pnpm build`                                                                |
| Direktori hasil build | `dist`                                                                                                        |
| Variabel build        | `NODE_VERSION=22.23.4`, `PNPM_VERSION=11.28.0`, `SKIP_DEPENDENCY_INSTALL=true`                                |
| Variabel Vite         | `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` sesuai lingkungan. Preview memakai Cloud Development. |

`SKIP_DEPENDENCY_INSTALL` menyerahkan instalasi kepada perintah build, sehingga versi terkunci dalam `pnpm-lock.yaml` dipakai secara eksplisit. Isi variabel Preview dan Production pada lingkungan masing-masing. Gunakan hanya URL Supabase dan publishable key pada variabel `VITE_*`. [Pengaturan build Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [Versi runtime Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/build-image/)

Cloudflare Pages melayani rute React melalui fallback SPA bawaannya ketika hasil build tidak memiliki `404.html` di akar. `_headers` meminta validasi ulang untuk `sw.js` dan manifest. Berkas Vite dengan nama berhash di `/assets/` dapat disimpan lebih lama di cache HTTP. [Perilaku fallback SPA](https://developers.cloudflare.com/pages/configuration/serving-pages/) · [Header Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/headers/)

## Batas cache service worker

Precache mencakup JavaScript dan CSS build, ikon tab, manifest, dan halaman offline statis. Navigasi mengambil halaman dari jaringan. Workbox menampilkan halaman offline saat permintaan navigasi gagal karena jaringan. Permintaan API, respons autentikasi, profil, dan data pesanan berjalan melalui jaringan dan berada di luar Cache Storage service worker.
