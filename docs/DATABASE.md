# Database

Supabase Cloud memakai PostgreSQL. Skema aktif, grant, fungsi, dan RLS harus dapat ditelusuri ke migrasi yang diterapkan. Nama entitas di bawah bersifat ilustratif dan perlu dicocokkan dengan migrasi repository.

## Profil akses gudang

Migrasi awal membuat `public.profiles` dengan UUID yang merujuk ke `auth.users`, nama tampilan opsional, dan waktu pembuatan `timestamptz`. Pengelola menambahkan profil setelah membuat akun Auth. API memberi akun terautentikasi hak baca atas profilnya sendiri. Peran anonim ditolak. Akun Auth tanpa profil belum memiliki akses ke dasbor. Alur penyiapan dan tes akses tersedia di [panduan pengembangan Supabase](../supabase/README.md).

## Model konseptual

Tahap integrasi menambahkan `marketplace_stores` dan `orders` untuk dasbor. Rincian barang tersimpan sebagai snapshot JSONB pada pesanan. Skema privat `wms_private` memuat antrean event, state otorisasi, dan token terenkripsi. Lihat [konfigurasi dan verifikasi marketplace](MARKETPLACE.md).

| Contoh entitas | Peran dan kandidat relasi |
| --- | --- |
| `marketplace_stores` | Toko per penyedia. Simpan ID toko eksternal dan kaitkan dengan cakupan akses yang disetujui. |
| `orders` | Pesanan milik satu toko. Catat ID order eksternal, status penyedia, dan waktu sinkronisasi. |
| `order_items` | Baris dalam satu pesanan. Bedakan SKU, identitas baris dari penyedia, dan kuantitas. Satu SKU dapat muncul lebih dari sekali. |
| `products`, `marketplace_skus` | Kandidat katalog internal dan pemetaan SKU atau varian per toko jika proses memerlukannya. |
| `webhook_events` | Kandidat pencatatan event, identitas deduplikasi, dan hasil pemrosesan. Batasi penyimpanan payload sesuai kebutuhan dan kebijakan retensi. |
| `store_credentials` | Kandidat penyimpanan token per toko dengan akses backend terbatas dan kebijakan rotasi. |

Nama, relasi, dan bentuk penyimpanan stok, reservasi, batch, serta kebutuhan produksi mengikuti [aturan bisnis](BUSINESS_RULES.md) setelah diputuskan. Model peran admin dan cakupan gudang atau toko juga perlu dikonfirmasi sebelum menyusun kebijakan akses final.

## Integritas dan konsistensi

- Gunakan foreign key dan constraint berdasarkan kontrak sumber yang diverifikasi. Untuk pesanan, kandidat unik adalah `(marketplace_store_id, external_order_id)` bila ID toko internal sudah mewakili penyedia dan toko. Untuk baris gunakan identitas baris stabil yang tersedia dari penyedia. Pastikan ruang lingkup ID event sebelum membuat constraint deduplikasi.
- Terapkan idempotensi dengan constraint dan upsert atau transaksi sesuai kebutuhan. Gunakan transaksi database untuk perubahan relasional yang harus berhasil bersama. Untuk retry dan event di luar urutan, gunakan versi atau waktu otoritatif yang berlaku, atau ambil ulang keadaan sumber bila diperlukan.
- Simpan waktu kejadian dan sinkronisasi secara terpisah dengan `timestamptz` saat mewakili titik waktu. Konversikan tampilan ke zona waktu operasional yang disepakati. Tinjau indeks berdasarkan filter, relasi, dan pola query yang nyata.

## Akses data dan kredensial

- Aktifkan RLS untuk tabel yang diekspos ke Data API dan batasi grant serta policy menurut peran. Uji sebagai pengguna dengan dan tanpa hak akses untuk setiap operasi yang dibuka. Terapkan pengecekan peran juga pada operasi backend yang memakai kredensial istimewa. [Panduan RLS Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Batasi token toko dan kredensial integrasi pada backend. Gunakan penyimpanan privat dengan kontrol akses, pengelolaan rotasi, dan perlindungan yang sesuai. Hindari memasukkan nilai rahasia atau data pelanggan ke seed, fixture, tangkapan layar, dan log.

## Perubahan skema

1. Tambahkan migrasi berurutan di `supabase/migrations/` sesuai konvensi repository. Sertakan grant, RLS, indeks, dan backfill yang diperlukan bersama perubahan skema.
2. Uji data baru dan data lama. Untuk perubahan bertahap, siapkan skema kompatibel lebih dulu, pindahkan data atau aplikasi, lalu hapus struktur lama setelah seluruh pengguna kode beralih.
3. Tulis dampak, urutan penerapan, dan rencana pemulihan ke PR. Tinjau bersama developer lain sebelum deployment. Perbarui tipe TypeScript yang dihasilkan bila repository menggunakannya.
