# Database

Supabase Cloud memakai PostgreSQL. Skema aktif, grant, fungsi, dan RLS harus dapat ditelusuri ke migrasi yang diterapkan. Nama entitas di bawah bersifat ilustratif dan perlu dicocokkan dengan migrasi repository.

## Profil akses gudang

Migrasi awal membuat `public.profiles` dengan UUID yang merujuk ke `auth.users`, nama tampilan opsional, dan waktu pembuatan `timestamptz`. Migrasi role membuat profil Guest otomatis saat Supabase Auth membuat akun dan melengkapi profil yang belum ada. RLS memberi pengguna hak baca atas profilnya sendiri. Alur penyiapan dan tes akses tersedia di [panduan pengembangan Supabase](../supabase/README.md).

Role bawaan adalah `guest`, `warehouse_admin`, `owner`, dan `super_admin`. RPC `list_wms_users` dan `set_wms_user_role` memeriksa role Super Admin di database. Perubahan role melalui RPC diserialisasi dan akun yang sedang masuk hanya dapat mengubah role pengguna lain. Tetapkan Super Admin pertama melalui Dashboard Supabase setelah memverifikasi UID akun.

Kelola Pengguna menampilkan tiga indikator dari `list_wms_users`. Email berarti akun memiliki alamat email, Kata sandi berarti kata sandi sudah disetel di Supabase Auth, dan Google berarti akun memiliki identitas Google yang terhubung. RPC hanya mengirim nilai boolean untuk indikator tersebut. Terapkan migrasi `20261209100000_list_user_auth_methods.sql` sebelum menerbitkan frontend yang menampilkan indikator. Frontend lama tetap dapat memakai hasil RPC karena kolom yang sudah ada dipertahankan.

## Produk dan daftar kerja

`marketplace_catalog_products` adalah sumber tab Produk Marketplace. Kunci toko dan ID produk marketplace menentukan satu listing. Gambar dan snapshot varian tersimpan bersama produk agar satu pembaruan mengganti detailnya dalam satu transaksi. Varian tetap tampil jika SKU seller kosong. `marketplace_products` masih menyimpan snapshot SKU yang berasal dari detail pesanan.

`master_products` menyimpan satu baris per SKU fisik dan pilihan `process_in_warehouse`. RLS memberi Owner dan Super Admin hak membaca Produk Marketplace dan mengelola Produk Master. Admin Gudang dapat membaca pesanan dan metadata toko yang dipakai untuk label pesanan. RPC `get_warehouse_orders` menerapkan filter SKU yang diproses. Guest hanya bisa membaca profilnya sendiri. Stok katalog marketplace adalah informasi listing dan tidak dipakai untuk keputusan stok gudang.

`wms_private.catalog_sync_jobs` menyimpan antrean berdasarkan toko dan target produk. Target kosong memindai listing secara bertahap dan menambahkan pekerjaan detail. Permintaan yang masih aktif memakai satu pekerjaan per target. Worker katalog dan pesanan berbagi penguncian saat mengambil pekerjaan untuk menghindari rotasi token bersamaan.

## Stok gudang

`stock_levels` menyimpan saldo barang jadi di rak per SKU Produk Master. `stock_movements` adalah buku mutasi yang hanya bertambah. Setiap baris mencatat jenis (`receipt` untuk Masuk, `issue` untuk Keluar, `count` untuk Opname), perubahan jumlah, hasil hitung untuk opname, saldo sesudahnya, catatan, pencatat, dan waktu. Koreksi dilakukan dengan catatan baru, bukan dengan mengubah riwayat.

Kedua tabel memakai RLS tanpa grant untuk browser. Akses hanya melalui RPC `security definer` yang memeriksa role Admin Gudang, Owner, atau Super Admin:

- `get_stock_levels(p_search, p_offset)` mengembalikan SKU yang diproses gudang atau yang masih memiliki stok, beserta saldonya. Maksimal 51 baris per halaman.
- `get_stock_movements(p_sku, p_before_recorded_at, p_before_id)` mengembalikan riwayat terbaru dengan kursor. Maksimal 21 baris per halaman.
- `record_stock_movement(p_sku, p_kind, p_quantity, p_note)` mengunci baris saldo, menghitung selisih, menolak saldo negatif, lalu menulis mutasi dan saldo dalam satu transaksi.

Tes kebijakan tersedia di `supabase/tests/warehouse-stock.sql`.

### Cadangan dan packing

Sesuai ADR-011, pesanan yang sudah dibayar dan menunggu dikirim (`wms_private.is_awaiting_packing`) mencadangkan stok tetapi belum mengurangi rak. **Tersedia = rak + finishing − cadangan.** `order_packings` mencatat pesanan yang sudah dipacking. `pack_order(order_id)` mengurangi rak dengan mutasi `pack` yang menyimpan `order_id`, dan menolak bila stok rak tidak cukup setelah pesanan yang lebih lama. `unpack_order(order_id)` mengembalikan stok dengan mutasi `unpack`. `get_packing_queue` dan `get_packed_orders` menampilkan antrian dari pesanan terlama. Tes: `supabase/tests/order-packing.sql`.

### Portal seller

Sesuai ADR-012, `store_sellers` menautkan toko ke akun ber-role `seller`. Hanya Super Admin yang mengubahnya melalui `set_store_seller`. Seller membaca data melalui `get_seller_orders`, `get_seller_summary`, dan `get_seller_stock`, yang hanya memuat pesanan dari toko miliknya serta angka stok tersedia. Pesanan tanpa SKU gudang berstatus `not_warehouse` dan tidak dihitung sebagai menunggu packing. Tes: `supabase/tests/seller-portal.sql`.

### Kelompok status pesanan

Sesuai ADR-014, `wms_private.order_status_group(platform, status, packed)` memetakan status asli Shopee dan TikTok Shop ke kelompok Daftar Pesanan. `get_order_list(p_tab, p_processed, p_platform, p_store_id, p_search, p_warehouse_only, p_sort, p_offset)` mengembalikan maksimal 21 pesanan per halaman. Tab `to_ship` menggabungkan kelompok `ready` (belum atur pengiriman), `arranged` (sudah atur pengiriman), dan `packed`. `p_processed` memilih `pending`, `done`, atau `packed`. Pencarian mencocokkan ID pesanan atau isi barang. `get_order_group_counts(p_platform, p_store_id, p_search, p_warehouse_only)` mengembalikan jumlah per kelompok dengan filter yang sama. Keduanya hanya untuk Admin Gudang, Owner, dan Super Admin. Tes: `supabase/tests/order-status-groups.sql`.

### Produksi

Sesuai ADR-013, `production_levels` menyimpan saldo per SKU di tahap `cut` (sudah dipotong, menunggu dijahit), `sewing`, dan `finishing`. `production_movements` mencatat setiap perpindahan tahap. `record_production(p_sku, p_action, p_quantity)` menerima aksi `cut`, `start_sewing`, `finish_sewing`, dan `finish`. Aksi `finish` menambah rak dengan mutasi stok `finish`.

Antrian tidak disimpan. `wms_private.pipeline_allocation()` menghitungnya setiap kali dibaca: setiap baris pesanan dipenuhi berurutan dari pesanan terlama dari rak, finishing, dijahit, dan dipotong, lalu sisanya menjadi kebutuhan potong. Karena itu, pesanan batal otomatis keluar dari antrian dan potongannya beralih ke pesanan berikutnya. `get_production_board` meringkas per SKU, sedangkan `get_sewing_queue` mengurutkan potongan per pesanan. Tes: `supabase/tests/production-queue.sql`.

## Model konseptual

Tahap integrasi menambahkan `marketplace_stores` dan `orders` untuk dasbor. Rincian barang tersimpan sebagai snapshot JSONB pada pesanan. Skema privat `wms_private` memuat antrean event, state otorisasi, dan token terenkripsi. Lihat [konfigurasi dan verifikasi marketplace](MARKETPLACE.md).

| Contoh entitas                 | Peran dan kandidat relasi                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `marketplace_stores`           | Toko per penyedia. Simpan ID toko eksternal dan kaitkan dengan cakupan akses yang disetujui.                                               |
| `orders`                       | Pesanan milik satu toko. Catat ID order eksternal, status penyedia, dan waktu sinkronisasi.                                                |
| `order_items`                  | Baris dalam satu pesanan. Bedakan SKU, identitas baris dari penyedia, dan kuantitas. Satu SKU dapat muncul lebih dari sekali.              |
| `products`, `marketplace_skus` | Kandidat katalog internal dan pemetaan SKU atau varian per toko jika proses memerlukannya.                                                 |
| `webhook_events`               | Kandidat pencatatan event, identitas deduplikasi, dan hasil pemrosesan. Batasi penyimpanan payload sesuai kebutuhan dan kebijakan retensi. |
| `store_credentials`            | Kandidat penyimpanan token per toko dengan akses backend terbatas dan kebijakan rotasi.                                                    |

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
