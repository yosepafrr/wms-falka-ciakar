# Arsitektur

## Tanggung jawab layanan

| Bagian | Tanggung jawab |
| --- | --- |
| Cloudflare Workers Static Assets | Menyajikan build statis React dan Vite. |
| React, TypeScript, Tailwind CSS, shadcn/ui | UI operasional tablet-first. PWA memakai manifest dan service worker sesuai konfigurasi repository. |
| Supabase Auth dan Data API | Sesi admin dan akses data pengguna sesuai kebijakan PostgreSQL. |
| Supabase PostgreSQL | Data pesanan dan operasional, constraints, transaksi, serta RLS. |
| Supabase Edge Functions | Otorisasi toko, webhook marketplace, pemanggilan API penyedia, dan operasi backend berhak khusus. |
| Supabase Cron | Pemicu berkala untuk pekerjaan yang disepakati, misalnya rekonsiliasi, retry, atau refresh token sesuai kebutuhan. |
| pnpm dan Docker | pnpm mengelola dependensi frontend. Docker dapat dipakai untuk menjalankan Supabase lokal. |

## Aliran data

1. Admin membuka PWA dari Cloudflare Workers Static Assets dan masuk melalui Supabase Auth. Browser menggunakan URL Supabase dan publishable key. Baca data melalui Data API dengan RLS atau fungsi yang menerapkan otorisasi sesuai operasi.
2. Untuk tahap Development, akun dengan profil WMS dapat memulai otorisasi toko melalui dasbor setelah Edge Function memvalidasi sesi Supabase Auth dan profilnya. Setelah peran superadmin tersedia, pembatasan aksi diterapkan di Edge Function serta navigasi dasbor. Callback backend memvalidasi `state` yang terikat pada permintaan awal dan menukar kode otorisasi di server. Simpan token toko dengan akses backend terbatas.
3. Marketplace mengirim event ke endpoint webhook backend. Validasi autentisitas sesuai kontrak penyedia sebelum menerima event. Catat event secara tahan lama atau selesaikan pemrosesan sesuai kontrak respons penyedia. Jalankan sinkronisasi secara idempoten dan jaga konsistensi pesanan serta barisnya saat terjadi retry atau pembaruan bersamaan.
4. Cron menjalankan pekerjaan yang diperlukan tanpa bergantung pada sesi admin. Autentikasi panggilan internal. Tentukan batas retry, cara menangani job tumpang tindih, dan indikator kegagalan yang bisa dilacak sebelum mengaktifkan job.

Callback otorisasi dan webhook memakai endpoint terpisah. `https://<project-ref>.supabase.co/functions/v1/tiktok-auth-callback` adalah contoh alamat callback berdasarkan diskusi FineSheet. Cocokkan URL per lingkungan, persyaratan HTTPS, signature, respons webhook, rate limit, dan cara refresh token dengan aplikasi marketplace yang telah didaftarkan. Perubahan konfigurasi autentikasi fungsi bersifat per endpoint. Endpoint eksternal yang tidak membawa JWT Supabase perlu memvalidasi kredensial atau signature penyedia sendiri. [Otorisasi Edge Functions](https://supabase.com/docs/guides/functions/auth-headers) · [Supabase Cron](https://supabase.com/docs/guides/cron)

## Struktur kode yang diusulkan

```text
src/
  components/ui/       Primitif UI
  components/layout/   Kerangka dan navigasi aplikasi
  components/shared/   Komponen lintas fitur
  features/            UI dan logika per fitur
  lib/                 Klien dan integrasi frontend bersama
  styles/              Token dan stylesheet global
supabase/
  functions/           Entry point backend dan kode bersama yang dipakai
  migrations/          Perubahan skema dan kebijakan akses
```

Pertahankan struktur repository yang sudah memenuhi tanggung jawab ini. Pisahkan kontrak payload eksternal dari model aplikasi. Simpan logika pemetaan per penyedia dan tempatkan aturan bisnis yang disetujui dekat domain atau transaksi yang menegakkannya.

## PWA dan operasional

- Baseline PWA meng-cache aset statis, dengan pesan saat jaringan terputus dan mekanisme pembaruan yang menjaga pekerjaan admin. Respons data bisnis terautentikasi, payload marketplace, dan token toko dikecualikan dari cache service worker. Simpan perubahan operasional setelah koneksi tersedia dan tampilkan kegagalan dengan jelas.
- Uji pembukaan rute langsung, login, reload sesudah deploy, dan pergantian versi service worker di preview HTTPS. Jaga pemisahan konfigurasi dan kredensial antara lingkungan pengembangan dan production.
- Catat hasil sinkronisasi, ID korelasi, dan waktu pemrosesan secara terstruktur. Singkirkan token, header rahasia, dan data pribadi dari log. Pantau kegagalan fungsi, job terjadwal, serta selisih data yang muncul saat rekonsiliasi.
