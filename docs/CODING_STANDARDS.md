# Standar kode

## Bahasa dan penamaan

| Bagian | Konvensi |
| --- | --- |
| UI dan dokumentasi | Bahasa Indonesia. Contoh “Pesanan”, “Coba lagi”, dan “Periksa koneksi lalu simpan ulang”. |
| Fungsi, variabel, props | Bahasa Inggris dan `camelCase`, misalnya `externalOrderId` dan `fetchOrderDetails`. |
| Komponen React dan tipe | Bahasa Inggris dan `PascalCase`, misalnya `OrderDetail` dan `MarketplaceOrder`. |
| Nama berkas baru | Ikuti konvensi folder. Gunakan `kebab-case` bila belum ada pola. |
| Objek PostgreSQL | Bahasa Inggris dan `snake_case`, misalnya `external_order_id`. |
| Kontrak eksternal | Pertahankan nama dan nilai dari penyedia pada adapter. Petakan ke bentuk internal di batas integrasi. |

## Implementasi

- Pakai tipe yang sudah ada. Validasi masukan pengguna dan respons eksternal di batas sistem. Pertahankan pengecekan tipe setelah payload lolos validasi. Gunakan `unknown` untuk data mentah yang belum dipersempit tipenya.
- Letakkan keputusan bisnis yang digunakan berulang dalam logika domain atau transaksi backend yang sesuai. Jaga komponen UI tetap fokus pada presentasi dan interaksi. Gunakan komponen bersama dan token semantik untuk pola UI berulang.
- Kembalikan pesan galat yang dapat dipahami admin. Simpan rincian teknis yang diperlukan untuk penelusuran di log backend dengan data sensitif disamarkan. Tangani loading, data kosong, dan gagal sesuai perilaku fitur.
- Gunakan pnpm. Ikuti konfigurasi lint, format, dan pemeriksaan yang sudah ada. Catat alasan penambahan dependensi dan ikutkan perubahan lockfile yang relevan.

## Kolaborasi dan review

1. Tentukan penanggung jawab fitur dan sebutkan file bersama yang akan disentuh. Sinkronkan dengan branch integrasi setelah memastikan perubahan lokal aman.
2. Buat PR dengan lingkup jelas. Gunakan [template PR](../.github/pull_request_template.md) dan beri bukti verifikasi. Minta developer lain meninjau perubahan bersama yang disebutkan di [AGENTS.md](../AGENTS.md).
3. Bila standar atau perilaku yang disepakati berubah, perbarui dokumen terkait dan, jika perlu, catat alasannya di [log keputusan](DECISIONS.md).

## Verifikasi sesuai perubahan

Gunakan skrip pnpm yang memang terdaftar di `package.json`, misalnya `pnpm lint`, `pnpm typecheck`, `pnpm test`, atau `pnpm build`. Catat pemeriksaan yang tersedia, hasil, dan langkah yang belum dijalankan. Jika tooling belum ada dan tim menambahkannya, ESLint dan Prettier dapat menangani kualitas serta format, Vitest untuk unit test, dan Playwright untuk alur browser. Penyediaan CI GitHub Actions dapat dilakukan saat skrip repo siap.

| Perubahan | Bukti yang relevan |
| --- | --- |
| UI | Cek portrait dan landscape, kontrol sentuh, fokus, serta keadaan UI yang berubah. Lampirkan tangkapan layar. |
| Aturan bisnis | Contoh input dan hasil yang disepakati, termasuk kasus batas yang memengaruhi jumlah. |
| Webhook atau Cron | Fixture tanpa data pribadi, pengiriman ulang, kegagalan parsial, dan rekonsiliasi jika relevan. |
| Database | Hasil migrasi di lingkungan pengembangan, pengujian akses yang diizinkan dan ditolak, serta dampak pada data lama. |
