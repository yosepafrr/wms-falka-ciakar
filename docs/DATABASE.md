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

`wms_private.stock_segments` membagi stok menurut giliran pesanan. `order_stock_slots` menyimpan giliran yang ditukar saat pesanan didahulukan (ADR-028), sedangkan `order_priorities` dan `order_priority_sources` menyimpan alasan dan asal stoknya. Pesanan satu paket yang didahulukan bersama memiliki `group_id` yang sama. Tabel itu hanya diakses lewat fungsi. `pack_order` memakai pembagian yang sama. `wms_private.packing_readiness` menentukan pesanan yang siap dipacking. `get_packing_queue` menyaringnya lewat `p_view` (`ready`, `not_ready`, atau semua) dan `get_packing_counts` menghitungnya. `get_packing_queue` menyertakan `combined_orders`, yaitu pesanan lain di paket yang sama selain yang batal beserta status packing-nya. Setiap pesanan tetap ditandai dipacking sendiri-sendiri karena stoknya dipotong per pesanan.

`find_packing_package` mencari paket dari nomor resi, nomor paket, atau nomor pesanan untuk scan label. Fungsi ini hanya membaca data. Penandaan tetap lewat `pack_order`.

### Retur

Sesuai ADR-030, `order_returns` mencatat setiap penerimaan dan `order_return_items` merinci jumlah bagus, perlu diperbaiki, dan tidak layak jual per barang. Kedua tabel hanya diakses lewat fungsi untuk Admin Gudang, Owner, dan Super Admin:

- `find_return_orders(p_code)` mencari pesanan dari resi retur, nomor retur, resi kirim, nomor paket, atau nomor pesanan, beserta jumlah yang belum kembali dan data retur marketplace-nya.
- `receive_order_return(p_order_id, p_reason, p_items, p_marketplace_return_id)` menerima barang lewat `record_order_return`, lalu menautkannya ke satu retur marketplace. Fungsi ini menolak jika pesanan punya beberapa retur dan returnya belum dipilih.
- `record_order_return` tidak bisa dipanggil langsung dari aplikasi. Fungsi ini mengunci pesanan, menolak jumlah yang berlebih, lalu menambah rak dengan mutasi `return` dan menambah tahap `finishing` tanpa penjahit. Di `sewer_levels`, `rework` pada tahap `finishing` berarti barang retur yang belum diproses.
- `cancel_order_return(p_return_id)` menarik kembali stoknya. Fungsi ini menolak jika barangnya sudah dipakai.
- `get_order_returns(p_offset, p_order_id)` mengembalikan riwayat, maksimal 21 baris per halaman.

`unpack_order` menolak pesanan yang barangnya sudah diterima kembali agar stok tidak bertambah dua kali. Tes: `supabase/tests/order-returns.sql`.

`marketplace_returns` menyimpan data retur dari API beserta status aslinya (ADR-031). `stage` dibaca oleh `wms_private.return_stage`. `stage_since` dan `shipped_at` hanya berubah saat posisi paket berubah. `wms_private.return_cases` menggabungkannya dengan pesanan yang batal setelah dipacking, lalu menentukan masalah dan kelompoknya. Batas harinya juga ada di fungsi itu. `return_case_closures` menyimpan kasus yang ditutup. Tabel ini hanya diakses lewat fungsi:

- `get_return_cases(p_bucket, p_offset)` dan `get_return_case_counts()` untuk daftar `missing`, `transit`, `request`, dan `closed`.
- `close_return_case` dan `reopen_return_case` untuk menutup dan membuka kasus.
- `get_return_sync_status()` untuk waktu pengambilan terakhir dan galat per toko.

`wms_private.return_sync_jobs` menyimpan antrean per toko dan `wms_private.return_sync_platforms` menentukan marketplace yang boleh dipanggil. Tes: `supabase/tests/marketplace-returns.sql`.

### Portal seller

Sesuai ADR-012, `store_sellers` menautkan toko ke akun ber-role `seller`. Hanya Super Admin yang mengubahnya melalui `set_store_seller`. Seller membaca data melalui `get_seller_orders`, `get_seller_summary`, dan `get_seller_stock`, yang hanya memuat pesanan dari toko miliknya serta angka stok tersedia. Pesanan tanpa SKU gudang berstatus `not_warehouse` dan tidak dihitung sebagai menunggu packing. Tes: `supabase/tests/seller-portal.sql`.

Retur dibaca lewat `get_seller_return_counts`, `get_seller_return_cases`, `get_seller_received_returns`, dan `get_seller_return_sync_status`. Kelompok dan batas harinya sama dengan pantauan gudang. Fungsi ini tidak mengembalikan nama petugas, penerimaan yang dibatalkan, atau rincian galat pengambilan data. Tes: `supabase/tests/seller-returns.sql`.

### Kelompok status pesanan

Migrasi `20261229090000_order_pull_batches.sql` menambahkan `claim_marketplace_batch` dan `finish_marketplace_batch` untuk `service_role`. Satu klaim memakai satu toko dan satu masa sewa. Penyimpanan memeriksa waktu pembaruan terbaru per ID dan memakai `complete_marketplace_event` satu kali per pesanan. `order_pull_status` menghitung jumlah detail selesai dan gagal dari event permintaan terakhir. Tes tersedia di `supabase/tests/order-pull-batches.sql`.

Sesuai ADR-014, `wms_private.order_status_group(platform, status, packed)` memetakan status asli Shopee dan TikTok Shop ke kelompok Daftar Pesanan. `get_order_list(p_tab, p_processed, p_platform, p_store_id, p_search, p_warehouse_only, p_sort, p_offset, p_attention)` mengembalikan maksimal 21 pesanan per halaman. Tab `to_ship` menggabungkan kelompok `ready` (belum atur pengiriman), `arranged` (sudah atur pengiriman), dan `packed`. `p_processed` memilih `pending`, `done`, atau `packed`. Pencarian mencocokkan ID pesanan atau isi barang. `get_order_group_counts(p_platform, p_store_id, p_search, p_warehouse_only, p_attention)` mengembalikan jumlah per kelompok dengan filter yang sama. Keduanya hanya untuk Admin Gudang, Owner, dan Super Admin. Tes: `supabase/tests/order-status-groups.sql`.

`wms_private.order_display_group` memindahkan kelompok ke `failed` atau `returned` menurut data retur dan penerimaan di gudang. Fungsi ini hanya dipakai `order_feed_filtered`, `get_order_detail`, dan `get_seller_orders` untuk tampilan. Aturan kerja gudang tetap memakai `order_status_group`. Tes: `supabase/tests/order-return-groups.sql`.

### Dasbor

`get_dashboard_summary()` mengembalikan satu objek JSON untuk Admin Gudang, Owner, dan Super Admin: jumlah per tahap kirim, pesanan yang perlu perhatian, saldo produksi, lima SKU dengan kekurangan stok rak terbesar, pesanan masuk 7 hari terakhir menurut tanggal WIB tanpa yang batal, dan ringkasan toko. `stores` bernilai `null` untuk Admin Gudang, dan seluruh hasil `null` untuk role lain. `wms_private.matches_attention` menjadi aturan tunggal bagi angka dasbor dan `p_attention` di Daftar Pesanan: `overdue`, `today`, `unprinted`, dan `message`. Tes: `supabase/tests/dashboard-summary.sql`.

### Produksi

Sesuai ADR-013, `production_levels` menyimpan saldo per SKU di tahap `cut` (sudah dipotong, menunggu dijahit), `sewing`, dan `finishing`. `production_movements` mencatat setiap perpindahan tahap. `record_production(p_sku, p_action, p_quantity, p_worker_id, p_note)` menerima aksi `cut`, `start_sewing`, `finish_sewing`, dan `finish`. Aksi `finish` menambah rak dengan mutasi stok `finish`.

Antrian tidak disimpan. `wms_private.pipeline_allocation()` menghitungnya setiap kali dibaca: setiap baris pesanan dipenuhi berurutan dari pesanan terlama dari rak, finishing, dijahit, dan dipotong, lalu sisanya menjadi kebutuhan potong. Karena itu, pesanan batal otomatis keluar dari antrian dan potongannya beralih ke pesanan berikutnya. `get_production_board` meringkas per SKU, sedangkan `get_sewing_queue` mengurutkan potongan per pesanan sesuai giliran stoknya, sehingga pesanan yang didahulukan naik. Tes: `supabase/tests/production-queue.sql`.

Sesuai ADR-029, `team_members` menyimpan nama penjahit dan tukang potong. `sewer_levels` merinci saldo tahap `sewing` dan `finishing` per penjahit, dan jumlahnya selalu sama dengan `production_levels`. Aksi `rework` mengembalikan barang dari `finishing` ke `sewing` dengan alasan. `production_movements` mencatat pelaksana dan alasannya. Akses diperiksa oleh `wms_private.can_manage_sewing()` untuk PIC Hanca dan `wms_private.can_manage_finishing()` untuk PIC Finishing. Tes: `supabase/tests/team.sql`.

Sesuai ADR-034, `cut_requests` menyimpan antrian potong manual dan sisanya, dibuat lewat `add_cut_request` dan dihapus lewat `cancel_cut_request`. `record_production` menerima `p_cut_request_id`, mengembalikan ID catatan, dan tidak lagi menyimpan tukang potong. `cancel_production` memindahkan barang ke tahap sebelumnya, menarik stok rak bila perlu, serta memulihkan tanda cetak, sisa antrian manual, dan tanda perbaikan. `get_production_history` menampilkan 20 catatan terbaru per tahap. `add_manual_handover(p_sku, p_worker_id, p_quantity)` mencatat potong dan serah sekaligus; catatan potongnya menunjuk ke catatan serah lewat `production_movements.handover_id` dan ikut batal bersamanya. Tes: `supabase/tests/production-undo.sql` dan `supabase/tests/manual-handover.sql`.

`get_hanca_deadlines()` mengisi beranda PIC Hanca: barang pesanan yang belum selesai dijahit dengan `ship_by` lewat atau kurang dari 48 jam, beserta tahap dan penjahit yang memegang SKU itu. Jahitan tidak terikat ke satu pesanan. PIC Hanca juga dapat membaca tahap `finishing` dari `get_sewer_levels()`. Tes: `supabase/tests/hanca-home.sql`.

`set_wms_user_name(p_user_id, p_name)` mengisi `profiles.display_name`, hanya untuk Super Admin. Nama kosong menghapusnya. Tes: `supabase/tests/user-names.sql`.

`orders.cancel_by` menyimpan waktu pembatalan otomatis dari `cancel_order_sla_time` TikTok Shop. Kolom ini kosong untuk Shopee dan untuk pesanan yang belum disinkronkan ulang sejak kolomnya ada. `wms_private.auto_cancel_date()` menghitung tanggal batal otomatis kedua marketplace sesuai [ADR-033](DECISIONS.md#adr-033--tanggal-batal-otomatis). Hasilnya dipakai `autoCancel` di `get_dashboard_summary` dan saringan `cancel_today` serta `cancel_tomorrow` di Daftar Pesanan.

`orders.cancel_requested` bernilai benar selama pembeli TikTok Shop meminta pembatalan dan seller belum memutuskan (`is_buyer_request_cancel`). `wms_private.cancel_requested` hanya menampilkannya untuk pesanan yang masih perlu dikirim. Nilai ini tidak mengubah status pesanan, stok, atau produksi. Permintaan batal di Shopee sudah berupa status `IN_CANCEL`.

Pesanan manual memakai tabel `orders`. Setiap seller punya satu baris `marketplace_stores` berplatform `manual` dengan ID akunnya sebagai `external_shop_id`, dan pesanan yang dibuat gudang memakai satu baris bersama. Baris itu dibuat saat pesanan pertama disimpan. Statusnya `READY`, `COMPLETED`, atau `CANCELLED`. `manual_orders` mencatat pembuat, cara penyerahan, data penerima, penutup, dan alasan batal, dan hanya diakses melalui RPC. Lihat [ADR-032](DECISIONS.md#adr-032--pesanan-manual).

Beranda PIC Finishing memakai `get_finishing_deadlines()` untuk barang yang batas kirimnya dekat, `get_finishing_counts()` untuk jumlah pekerjaan, dan `get_finishing_history()` untuk 50 pemeriksaan terakhir. PIC Finishing juga membaca barang yang sedang diperbaiki dari `get_sewer_levels()`. Tes: `supabase/tests/finishing-home.sql`.

`get_picking_list` dan `get_cutting_list` menyediakan data cetak A4 dari `packing_readiness` dan `pipeline_allocation`. Keduanya mengikuti akses gudang dan hanya memuat isi yang belum dicetak. Tes: `supabase/tests/print-lists.sql`.

`create_picking_sheet`, `create_cutting_sheet`, dan `create_sewing_sheet` menyimpan isi kertas di `print_sheets`. `print_sheet_orders` mencatat isi pesanan saat dicetak, sedangkan `print_sheet_cuts.remaining` menyimpan jumlah per SKU yang sudah dicetak tetapi belum dicatat dipotong (daftar potong) atau mulai dijahit (daftar jahit). Trigger pada `production_movements` menguranginya saat tahap itu dicatat. `cancel_print_sheet` mengembalikan isinya ke daftar. `print_sheet_checks` menyimpan centang per cetakan dan SKU, ditambah pesanan untuk daftar jahit, lewat `set_print_sheet_check` tanpa mengubah stok atau produksi. Semua tabel ini hanya diakses lewat fungsi. Tes: `supabase/tests/print-sheets.sql`, `supabase/tests/print-sheet-checks.sql`, dan `supabase/tests/sewing-list.sql`.

### Isi paket

Sesuai ADR-015, `product_components` menyimpan komponen per SKU paket dan hanya diubah lewat `set_product_components(p_bundle_sku, p_components)`. `wms_private.warehouse_lines(items)` memecah paket menjadi komponen dan menjadi sumber tunggal kebutuhan stok, packing, dan produksi. Varian baris paket tidak diteruskan ke komponen. Tes: `supabase/tests/product-bundles.sql`.

### Koreksi, pengiriman, dan label

Migrasi `20261228160000_print_transfer.sql` menambahkan `wms_private.print_transfers`. Hanya Edge Function `print-transfer` memakai RPC `put_print_transfer` dan `take_print_transfer` dengan `service_role`. Pengambilan menghapus data terenkripsi secara atomik. Kedaluwarsa setelah dua menit, lalu Cron `wms-print-cleanup` membersihkannya setiap menit. Kunci dekripsi hanya dikirim ke aplikasi Android.

- `orders.items` adalah data asli marketplace. `orders.work_items` adalah hasil koreksi yang dijaga trigger dan dipakai semua perhitungan gudang. `order_item_corrections` menyimpan riwayat, dan `correct_order_item` menambahkannya. Baris dikenali dari ID produk, ID varian, SKU, dan nama varian. Bila identitas itu berubah di marketplace, koreksinya tidak lagi berlaku.
- Isi paket khusus (ADR-024) disimpan di `order_item_corrections.components` dan diteruskan sebagai `contents` pada baris `work_items`, dengan jumlah yang sudah mencakup seluruh paket. `warehouse_lines` dan `items_with_components` memakai `contents` bila ada, lalu `product_components` bila tidak. Kunci `contents` dari data marketplace dibuang. Tes: `supabase/tests/order-bundle-contents.sql`.
- Barang seller (ADR-025) ditandai `master_products.supplied_by_seller`. `warehouse_lines` mengabaikannya, sedangkan `seller_lines` mengembalikan barang seller dan baris di luar SKU gudang. Penerimaan disimpan di `order_seller_receipts` lewat `set_seller_item_received` dan diperiksa oleh `pack_order`. Seller membaca `get_seller_goods` untuk tokonya sendiri. Tes: `supabase/tests/seller-goods.sql`.
- Penandaan seller disimpan di `seller_products` dan usulan isi paket di `bundle_proposals` (ADR-026). Seller hanya mengubahnya lewat `set_seller_products`, `propose_bundle`, dan `withdraw_bundle_proposal` untuk tokonya sendiri. `review_bundle_proposal` membuat baris Produk Master dengan `seller_store_id`. Setiap baris `orders.work_items` membawa `storeId` agar SKU milik satu toko tidak berlaku di toko lain. Tes: `supabase/tests/seller-products.sql`.
- `find_order_products` mencari barang gudang dan barang seller dari toko pesanan. Dengan `p_with_bundles`, hasilnya hanya SKU terdaftar termasuk paket, untuk mengganti SKU. Fungsi ini dan `correct_order_item` dapat dipakai Admin Gudang tanpa hak baca `master_products` (ADR-027). `correct_order_item` menerima `{"sellerSku"}` untuk produk bertanda dan `{"name"}` untuk nama yang diketik, lalu mengubahnya menjadi SKU milik toko itu. Tes: `supabase/tests/order-seller-products.sql`.
- `orders` menyimpan `ship_by`, `buyer_message`, `shipping_service`, `shipping_carrier`, dan `packages`. Worker mengirimnya melalui parameter opsional `p_details` pada `complete_marketplace_event`, sehingga worker lama tetap berjalan setelah migrasi. `wms_private.due_status` menghitung penanda tenggat.
- `label_prints` mencatat dokumen label yang berhasil dibuat setelah tindakan cetak per paket lewat `mark_label_printed` ([ADR-021](DECISIONS.md#adr-021--cetak-label-massal-dan-status-cetak-otomatis)). `wms_private.packages_with_prints` menghitung cetakan dari semua pesanan di toko yang sama dengan ID paket yang sama, dan `combinedOrders` memuat pesanan lain di paket itu selain yang batal. `get_label_request` dan `request_order_refresh` hanya untuk `service_role`.
- `get_order_detail(p_order_id)` memuat detail, ketersediaan komponen, dan riwayat koreksi. Tes: `supabase/tests/order-corrections.sql` dan `supabase/tests/order-shipping.sql`.

### Atur pengiriman

- `store_shipping_permissions` menyimpan riwayat izin per toko dan baris terakhir yang berlaku. Toko tanpa baris berarti tidak diizinkan. `set_store_shipping` hanya untuk Owner dan Super Admin, sedangkan `get_shipping_stores` mengembalikan toko yang diizinkan kepada role gudang.
- `shipment_arrangements` mencatat setiap permintaan dengan hasil `pending`, `succeeded`, `failed`, atau `unknown`. Browser tidak dapat membaca kedua tabel secara langsung.
- `begin_shipment` memeriksa role, izin, dan status di dalam satu transaksi, lalu mengunci per toko dan paket. Permintaan untuk paket yang sama ditolak selama 10 menit kecuali yang sebelumnya `failed`.
- `finish_shipment` menyimpan hasil dan mengantrekan pembaruan semua pesanan di paket. Kedua fungsi ini dan `get_shipment_request` hanya untuk `service_role`.

### Notifikasi dan realtime

Sesuai ADR-018, trigger `notify_order_change` menulis `order_notifications` yang unik per pesanan dan jenis. Notifikasi `cancelled` memerlukan catatan `new_order` untuk pesanan yang sama sebagai bukti pernah masuk Perlu Dikirim. `notification_reads` menyimpan batas baca per pengguna. `push_subscriptions` menyimpan perangkat dan hanya menerima host layanan push yang dikenal. `claim_push_notifications` memberikan setiap notifikasi satu kali kepada worker. Perangkat seller dikirim terpisah di `sellerSubscriptions` beserta daftar tokonya, dan worker hanya mengirim peristiwa dari toko itu. Seller membaca notifikasi lewat `get_order_notifications`, bukan langsung dari tabel. `orders` dan `order_notifications` masuk publikasi `supabase_realtime`, dan RLS tabel berlaku untuk setiap penerima. Tes: `supabase/tests/order-notifications.sql`.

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

### Produk Master dan Daftar Pesanan (WMS-046)

Indeks unik `master_products_sku_lower_key` mencegah duplikat berdasarkan `lower(sku)`. Pencocokan SKU master mengabaikan kapitalisasi dan spasi di tepi. Stok memakai SKU master yang tersimpan. Katalog dan pesanan mempertahankan ejaan sumber. Spasi di tengah dan tanda baca tetap membedakan SKU.

Daftar Pesanan selalu mengirim `p_warehouse_only = true` pada daftar, jumlah per tab, dan detail. Filter memakai SKU efektif setelah koreksi, pilihan `process_in_warehouse`, dan batas toko. Pesanan tanpa baris yang memenuhi syarat disembunyikan. Dasbor memakai filter gudang yang sama untuk tahap, perhatian, risiko batal otomatis, dan grafik harian. Statistik koneksi toko dan alur packing tetap memakai aturan masing-masing.

`save_master_product` menyimpan SKU, atribut, dan perubahan isi paket dalam satu transaksi. FK meneruskan perubahan SKU ke stok, produksi, paket, dan referensi operasional. SKU asli di pesanan dan katalog tetap mengikuti marketplace. Perubahan SKU dapat memutus kecocokan dengan SKU lama. Penghapusan mengikuti RLS dan ditolak jika masih ada relasi operasional. Referensi SKU di JSON koreksi isi paket juga melindungi SKU dari perubahan dan penghapusan.

`list_marketplace_catalog` menyertakan `master_count` per produk. `get_catalog_master_skus` mengembalikan SKU terdaftar untuk varian produk tersebut. Status master mencakup produk nonaktif dan barang seller yang sesuai dengan toko.

Konversi massal WMS-046 memakai `convert_catalog_to_master` dengan RLS, maksimal 50 produk per toko. Setiap SKU unik menghasilkan satu master. Pilihan Diproses gudang hanya berlaku untuk SKU baru.

Kolom total_count pada list_marketplace_catalog menghitung produk per toko setelah pencarian nama atau SKU varian, sebelum batas halaman.

Notifikasi masuk dan batal memakai warehouse_order_items untuk pemicu, riwayat, RLS, dan push. Riwayat lama tetap tersimpan. Notifikasi siap serah pesanan manual tetap khusus seller. Dasbor membatasi ringkasan produksi ke SKU aktif gudang.

Fungsi delete_master_products memakai RLS dan satu transaksi untuk 1 sampai 50 SKU. Jika ada relasi terlindungi atau jumlah SKU terhapus berbeda dari pilihan, seluruh transaksi dibatalkan.

Fungsi get_catalog_page menghitung status per toko setelah pencarian dan sebelum paginasi. Shopee memakai NORMAL, BANNED, REVIEWING, UNLIST. TikTok Shop memakai ACTIVATE, PENDING, FAILED, FREEZE, PLATFORM_DEACTIVATED, SELLER_DEACTIVATED, DRAFT, DELETED. Status kosong atau asing masuk Belum diketahui.

get_seller_catalog memprioritaskan kategori master yang sesuai dengan toko. Barang seller memakai state own dan masterSeller bernilai true. Hapus tanda hanya tersedia untuk penanda seller sendiri. SKU master nonaktif memakai state inactive.

import_product_bom menerima maksimal 1.000 paket dengan 2 atau 3 komponen masing-masing 1 unit. Pratinjau memeriksa master, stok, produksi, duplikat dan paket bertingkat. Penyimpanan memeriksa ulang semua baris dalam satu transaksi menggunakan set_product_components.

get_catalog_page menghitung bundle_count per produk. get_catalog_variant_status mengembalikan status BOM per SKU yang cocok dengan master dan toko. Badge hanya muncul jika ada komponen di product_components.

import_master_products memeriksa hak pengelola, duplikat tanpa membedakan kapitalisasi dan kategori sebelum menyimpan maksimal 1.000 SKU dalam satu transaksi. Lembar Master memakai kolom SKU, Nama produk, Kategori.
