# Panduan kerja WMS Falka Ciakar

File ini menjadi sumber instruksi bersama bagi kedua developer, Codex, dan Claude Code. Claude Code memuatnya melalui [CLAUDE.md](CLAUDE.md). Masukkan preferensi yang berlaku untuk tim ke repository agar tersedia di setiap sesi.

## Sebelum mengubah kode

1. Periksa status Git, implementasi terkait, dan perintah di `package.json`. Pertahankan perubahan lokal milik developer lain.
2. Baca [konteks proyek](docs/PROJECT_CONTEXT.md) dan [backlog tim](docs/BACKLOG.md). Untuk tugas yang ditugaskan, periksa ruang lingkup, dependensi, kriteria selesai, dan dokumen terkait sebelum mulai.
3. Koordinasikan kepemilikan modul dan file bersama dengan developer lain. Ikuti branch integrasi yang digunakan repository.
4. Jika dokumen, kode, dan kebutuhan baru berbeda, jelaskan selisihnya di PR. Untuk keputusan bisnis yang terbuka, minta keputusan pemilik proses sebelum mengubah hasil operasional.

## Standar yang berlaku

- Tulis dokumentasi, label, instruksi, dan pesan UI dalam bahasa Indonesia. Gunakan bahasa Inggris pada identifier kode, API internal, dan database. Pertahankan nama dan nilai eksternal sesuai kontrak penyedia.
- Prioritaskan alur admin di tablet portrait dan landscape. Gunakan token semantik navy dan krem serta komponen bersama. Cek sentuh, keyboard, kontras, dan keadaan layar sesuai [sistem desain](docs/DESIGN_SYSTEM.md).
- Terapkan transisi halus pada interaksi dan perubahan keadaan komponen frontend. Ikuti [panduan animasi](docs/DESIGN_SYSTEM.md#animasi-dan-transisi) dan hormati preferensi pengguna untuk mengurangi gerakan.
- Saat membuat atau mengubah dropdown, menu, dialog, dan drawer, gunakan komponen bersama dan terapkan [panduan gaya komponen interaktif](docs/DESIGN_SYSTEM.md#gaya-komponen-interaktif), termasuk gaya pilihan aktif dan overlay modal dengan blur ringan.
- Gunakan React, Vite, TypeScript, Tailwind CSS, shadcn/ui, dan pnpm. Frontend PWA di Cloudflare Workers Static Assets. Auth, PostgreSQL, Edge Functions, dan Cron di Supabase Cloud. Docker opsional untuk lingkungan Supabase lokal. Ikuti [arsitektur](docs/ARCHITECTURE.md) dan [standar kode](docs/CODING_STANDARDS.md).
- Tempatkan webhook, pertukaran token marketplace, dan kredensial istimewa di backend. Data yang diakses browser mengikuti kebijakan RLS. Perubahan skema masuk lewat migrasi yang ditinjau bersama. Lihat [panduan database](docs/DATABASE.md).
- Jangan menetapkan alokasi stok per order atau agregat, definisi batch, atau pemetaan status marketplace dari asumsi. Catat pertanyaan di [aturan bisnis](docs/BUSINESS_RULES.md) dan keputusan yang disepakati di [log keputusan](docs/DECISIONS.md).

## Akses Production saat pengembangan

- Periksa target Supabase dan akun toko sebelum menjalankan aplikasi lokal, skrip, pengujian, CLI, atau konfigurasi integrasi. Saat localhost atau preview terhubung ke Production, gunakan sesi itu hanya untuk membuka dan memeriksa data yang sudah ada.
- Hentikan pengujian atau otomasi jika targetnya Production dan aksinya dapat mengubah data, koneksi, atau konfigurasi. Ini mencakup penghapusan produk, perubahan nama, atribut, varian, SKU, harga, stok, atau status listing, serta perubahan pesanan dan pengaturan toko live. Larangan berlaku melalui UI WMS, SQL, API, Edge Function, webhook, Cron, dan portal marketplace.
- Gunakan Supabase Development atau stack lokal dan toko sandbox untuk menguji aksi tulis, migrasi, sinkronisasi manual, otorisasi ulang, dan perubahan konfigurasi integrasi. Gunakan kredensial pengembangan untuk pengujian dan fixture.
- Rancang fitur baru agar aksi tulis ke toko live memerlukan persetujuan eksplisit pemilik proyek. Sebelum dirilis, batasi aksi tersebut di backend dan verifikasi penolakannya di Development. Konfigurasi Production seperti scope API, callback, webhook, secret, dan Cron hanya diubah melalui proses rilis yang disetujui.

## Sebelum meminta review

- Jalankan pemeriksaan yang sudah tersedia dan relevan. Tulis hasil dan pemeriksaan yang belum dilakukan. Untuk perubahan UI, sertakan tangkapan layar portrait dan landscape serta viewport yang diperiksa.
- Jika mengerjakan tugas dari [backlog tim](docs/BACKLOG.md), perbarui tugas tersebut di `docs/BACKLOG.md` sebelum menyerahkan hasil. Centang kriteria yang sudah diverifikasi dan ubah status menjadi **Selesai** setelah seluruh kriteria terpenuhi dan pemeriksaan yang relevan lulus. Jika masih ada pekerjaan atau verifikasi yang tertunda, catat sisanya dan gunakan status yang sesuai.
- Gunakan [template PR](.github/pull_request_template.md). Minta review developer lain untuk perubahan token, komponen bersama, layout, skema atau RLS, kontrak integrasi, konfigurasi bersama, dan aturan bisnis.
- Perbarui dokumen yang terdampak dalam PR yang sama. Gunakan [README](README.md) sebagai panduan masuk untuk developer.
