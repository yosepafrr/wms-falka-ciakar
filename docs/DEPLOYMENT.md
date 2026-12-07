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

Workers Static Assets menyajikan `index.html` saat browser membuka rute React seperti `/login` langsung. `_headers` meminta validasi ulang untuk `sw.js` dan manifest. Berkas Vite dengan nama berhash di `/assets/` dapat disimpan lebih lama di cache HTTP. Setelah deployment, uji login dan muat ulang rute internal dari URL HTTPS. [Perilaku fallback SPA](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) · [Header aset statis Workers](https://developers.cloudflare.com/workers/static-assets/headers/)

## Batas cache service worker

Precache mencakup JavaScript dan CSS build, ikon tab, manifest, dan halaman offline statis. Navigasi mengambil halaman dari jaringan. Workbox menampilkan halaman offline saat permintaan navigasi gagal karena jaringan. Permintaan API, respons autentikasi, profil, dan data pesanan berjalan melalui jaringan dan berada di luar Cache Storage service worker.
