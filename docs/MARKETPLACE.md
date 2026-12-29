# Penerimaan pesanan marketplace

## Endpoint pengembangan

Gunakan aplikasi marketplace dan toko uji. Setelah deployment Supabase Development disetujui, alamat dasarnya berbentuk `https://<project-ref>.supabase.co/functions/v1`. Daftarkan alamat HTTPS lengkap berikut setelah receiver berjalan.

| Platform    | Otorisasi pemilik toko              | Webhook dan izin                                                                                                                                           |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shopee      | `/marketplace-authorization/shopee` | `/shopee-webhook` dengan **Order Status Push** (kode 3) dan izin `v2.order.get_order_detail`.                                                              |
| TikTok Shop | `/marketplace-authorization/tiktok` | `/tiktok-webhook` dengan **Order Status Change** (tipe 1), **Cancellation Status Change** (tipe 11), `seller.order.info`, dan `seller.authorization.info`. |

Gunakan **Get Test Push** untuk Shopee dan **Development Shop** untuk TikTok Shop. Konfirmasi pengaturan callback Shopee dari console Indonesia, termasuk apakah verifikasi URL memakai contoh kiriman yang ditandatangani. `SHOPEE_WEBHOOK_URL` harus identik dengan URL webhook yang didaftarkan. Callback otorisasi dan webhook memiliki alamat masing-masing. [Izin Shopee](https://cdngarenanow-a.akamaihd.net/shopee/seller/seller_cms/b17e7e1846b98c422e4404f223b9f65f/%5BTW%5D%5BOpen%20API%5DAPI%E4%B8%B2%E6%8E%A5%E8%AA%AA%E6%98%8E%E4%BA%8B%E9%A0%85%20%282020_10_21%29_newnew.pdf#page=12) · [Webhook TikTok Shop](https://partner.tiktokshop.com/docv2/page/configuration-guide) · [Get Authorized Shops](https://partner.tiktokshop.com/docv2/page/6507ead7b99d5302be949ba9)

## Menyiapkan kredensial dan otorisasi toko

Otorisasi dan API sandbox Shopee menggunakan `https://openplatform.sandbox.test-stable.shopee.sg`. Saat **Verify and Save**, receiver memverifikasi HMAC-SHA256 dari URL callback lengkap, pemisah `|`, dan isi permintaan asli. Gunakan URL callback yang sama persis pada portal Shopee dan `SHOPEE_WEBHOOK_URL`.

1. Salin [contoh environment backend](../supabase/functions/.env.example) ke `supabase/functions/.env.local` untuk Stack Development lokal. Isi kredensial kedua aplikasi dan URL sesuai lingkungan. Gunakan link otorisasi seller dari Partner Center Indonesia sebagai `TIKTOK_AUTHORIZATION_URL`, termasuk parameter `service_id`. Konfigurasikan redirect TikTok ke URL otorisasi di tabel.
   Di Shopee sandbox, gunakan **Test Partner ID** dan **Test Partner Key** untuk `SHOPEE_PARTNER_ID` dan `SHOPEE_PARTNER_KEY`. Isi `SHOPEE_PUSH_PARTNER_KEY` dengan **Test Push Partner Key** dari **Push Mechanism → Set Push** untuk verifikasi webhook.
2. Buat tiga nilai independen. `MARKETPLACE_TOKEN_KEY` memakai 32 byte acak dalam Base64. `MARKETPLACE_OWNER_SECRET` dan `MARKETPLACE_WORKER_SECRET` masing-masing minimal 32 karakter acak. Simpan di pengelola secret Supabase Development saat deployment disetujui. Pengguna dasbor memakai publishable key Supabase.
3. Atur `MARKETPLACE_APP_URL` di backend ke alamat dasar frontend WMS, misalnya `http://localhost:5173` untuk tim Development yang memakai frontend lokal atau origin HTTPS Cloudflare Workers untuk frontend yang sudah dihosting. Masuk ke WMS sebagai Owner atau Super Admin, buka **Toko Marketplace**, lalu pilih marketplace dan buka tautan otorisasi. Gunakan akun seller toko uji untuk menyetujui akses. Tautan berlaku 15 menit dan callback hanya dapat dipakai sekali. Setelah token terenkripsi dan toko disimpan, callback mengarahkan pengguna kembali ke **Toko Marketplace**. Operator yang memakai terminal privat tetap dapat mengirim `POST` ke endpoint otorisasi platform dengan header `x-wms-secret` bernilai `MARKETPLACE_OWNER_SECRET`.
4. Aktifkan webhook di portal lalu buat satu pesanan uji di masing-masing platform. Konfirmasi status awal dan pembatalan terlihat di dasbor. Shopee memakai ID sebagai label awal dan menggantinya dengan nama dari API saat sinkronisasi katalog penuh. TikTok Shop memakai nama dari API toko yang diotorisasi.

## Pemrosesan dan pemulihan

- Receiver memeriksa HMAC atas body asli dan menyimpan event sah secara tahan lama sebelum merespons HTTP 200. Dedup TikTok memakai `tts_notification_id` dan dedup Shopee memakai hash body. Pemroses mengambil detail terkini dan menyimpan pesanan beserta rincian barang dalam satu transaksi. Pembaruan dari detail yang lebih lama tidak menimpa versi yang lebih baru.
- Jika log `shopee-webhook` memuat `Shopee webhook shop is not linked.`, cocokkan `shopId` dari kiriman dengan daftar **Toko Marketplace**. Kiriman untuk toko yang belum terhubung mendapat HTTP 503 dan belum masuk antrean.
- Worker memproses hingga lima event per pemanggilan dan memproses satu event sekaligus untuk menjaga urutan tulis serta rotasi token. Retry awal tersedia setelah 15 detik, dengan penundaan bertahap dan maksimum enam percobaan. Event yang habis percobaan berstatus `failed` di `wms_private.marketplace_events` dengan kode galat untuk ditinjau operator.
- Setelah deployment Development disetujui, jadwalkan Supabase Cron setiap menit untuk mengirim `POST` ke `/marketplace-worker`. Simpan URL dan worker secret di Supabase Vault. Jadwal mengirim worker secret melalui header `x-wms-secret`. Endpoint yang sama dapat dipanggil dari terminal operator untuk uji retry. Pastikan scheduler berjalan sebelum uji pemulihan ujung ke ujung. [Supabase Cron](https://supabase.com/docs/guides/cron) · [Menjadwalkan panggilan Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)
- Selama halaman **Daftar Pesanan** aktif, daftar meminta pembaruan setiap 15 detik. Halaman ini menampilkan status asli pemasok, nama produk, varian, SKU, kuantitas, dan thumbnail dari detail pesanan jika tersedia. Snapshot pesanan menyimpan ID produk dan varian marketplace ketika dikirim penyedia. Pesanan lama tanpa gambar tetap terbaca, dan gambar dimuat saat rincian produk terlihat. Owner, Super Admin, dan Admin Gudang dapat membuka halaman ini dari navigasi. Admin Gudang diarahkan langsung ke Daftar Pesanan saat membuka halaman utama. Aturan produk siap diproses, alokasi stok, dan pengelompokan produksi mengikuti keputusan pemilik proses.

Setelah menerapkan migrasi ekstensi `pg_cron` dan `pg_net` di proyek Development yang disetujui, simpan URL dan secret worker dalam Vault dengan nama `marketplace_worker_url` dan `marketplace_worker_secret`. Gunakan nilai worker yang sama pada Edge Function Secret `MARKETPLACE_WORKER_SECRET`. Buat jadwal per lingkungan setelah worker dan Vault siap.

```sql
select cron.schedule('marketplace-order-worker', '* * * * *', $schedule$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'marketplace_worker_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-wms-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'marketplace_worker_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$schedule$);
```

## Sinkronisasi katalog produk

- Toko baru mendapat pekerjaan impor katalog ketika otorisasi berhasil. Untuk toko lama, pilih toko di **Kelola Produk → Produk Marketplace**, lalu tekan **Sinkronkan semua produk toko**. Satu listing marketplace tampil sebagai satu baris per toko. Klik baris untuk membuka varian dan SKU, atau pilih **Detail** untuk membuka informasi produk.
- Saat sinkronisasi penuh Shopee, worker meminta nama toko lewat `v2.shop.get_shop_info`. Nama yang berhasil disimpan tampil di **Toko Marketplace**, filter katalog, dan **Daftar Pesanan**. Jika API profil gagal, katalog tetap diproses dengan nama yang tersimpan.
- Pilih **Semua toko** untuk melihat kelompok katalog dari seluruh toko dan mencari nama produk atau SKU dengan satu kolom pencarian. Gunakan navigasi halaman toko jika toko lebih dari lima. Pemilihan produk dan tombol sinkronisasi berlaku pada toko di kelompoknya masing-masing.
- Tab **SKU tidak cocok** membandingkan SKU varian dengan Produk Master memakai katalog yang terakhir disinkronkan. Huruf besar dan kecil dibedakan, sama seperti saat pesanan diproses. Daftar ini hanya membaca data. Varian yang ditandai milik seller atau sedang diusulkan sebagai paket tidak dihitung.
- Owner dan Super Admin bisa menyinkronkan satu produk dari halaman detail, hingga 50 produk pilihan, atau seluruh produk satu toko. Worker memindai daftar sesuai paginasi API lalu mengambil detail per produk. Data terakhir yang berhasil disimpan tetap tersedia jika pencarian atau detail produk gagal atau produk tidak lagi dikembalikan API.
- Untuk TikTok Shop, aktifkan **Product Basic** (`seller.product.basic`) dan otorisasi ulang toko jika izin belum ikut diberikan. Untuk Shopee, pastikan aplikasi bisa mengakses daftar produk, informasi dasar, dan daftar model produk. [TikTok Shop Search Products](https://partner.tiktokshop.com/docv2/page/6503081a56e2bb0289dd6d7d) · [Shopee Get Item List](https://open.shopee.com/documents/v2/v2.product.get_item_list?module=89&type=1)
- Pada lingkungan yang disetujui, terapkan migrasi `20261210000000_marketplace_catalog.sql`, deploy `marketplace-worker` terbaru, lalu verifikasi job `marketplace-order-worker` berjalan setiap menit dan terhubung ke Vault. Migrasi menambahkan `marketplace-catalog-daily` dengan `59 16 * * *`. Jadwal itu mengantrekan pembaruan pada 23.59 WIB bila `cron.timezone` menggunakan UTC. Verifikasi pengaturan tersebut dan riwayat kedua job sebelum mengandalkan jadwal otomatis.

## Tarik pesanan manual

Gunakan fitur ini saat webhook tidak terkirim, misalnya pada sandbox Shopee, atau untuk memulihkan pesanan setelah webhook gagal diterima.

- Owner atau Super Admin membuka **Toko Marketplace**, memilih rentang 1, 3, 7, atau 15 hari terakhir pada toko, lalu menekan **Tarik pesanan**. Batas 15 hari mengikuti batas rentang `v2.order.get_order_list` Shopee.
- `marketplace-worker` mengambil daftar pesanan per halaman berdasarkan waktu pembaruan pesanan: `v2.order.get_order_list` untuk Shopee dan **Search Orders** (`/order/202309/orders/search`) untuk TikTok Shop. Setiap pesanan masuk ke `wms_private.marketplace_events` dengan kunci `pull:<waktu permintaan>:<ID pesanan>`, lalu diproses seperti event webhook.
- Worker mengutamakan webhook dan mengambil hingga 10 ID unik per toko dalam satu permintaan detail. Event yang siap untuk pesanan yang sama digabung saat klaim. Event yang tiba sesudah klaim tetap diproses. Detail yang hilang atau belum mutakhir masuk antrean ulang. Shopee masih mengambil nomor resi per paket bila diperlukan.
- Daftar Pesanan dan Toko Marketplace menampilkan jumlah detail tersimpan dan gagal. Tombol penarikan tetap nonaktif sampai detail selesai diproses.
- Saat rilis, terapkan migrasi `20261229090000_order_pull_batches.sql` sebelum memperbarui `marketplace-worker`, `shopee-webhook`, dan `tiktok-webhook`. Ketiganya memakai worker bersama. Terbitkan frontend setelahnya.
- Satu toko hanya punya satu permintaan aktif di `wms_private.order_pull_jobs`. Tarik ulang memproses pesanan dalam rentang itu lagi tanpa membuat pesanan ganda, dan versi yang lebih lama tidak menimpa versi yang lebih baru.
- Tarik pesanan, pemrosesan event, dan sinkronisasi katalog memakai slot pemrosesan yang sama agar token toko tidak di-refresh bersamaan. Kegagalan dicoba ulang dengan penundaan bertahap hingga enam percobaan, dan alasannya tampil di halaman toko.
- Untuk TikTok Shop, Search Orders memakai izin `seller.order.info` yang sudah diminta saat otorisasi.

## Data retur

`marketplace-worker` mengambil data retur setiap toko sekali per jam (ADR-031). Pengambilan pertama membaca 45 hari terakhir dalam rentang 15 hari. Worker memakai slot yang sama dengan pesanan dan katalog, dan mendahulukan pesanan. Kegagalan dicoba enam kali, lalu diulang enam jam kemudian. Halaman Retur menampilkan toko yang datanya gagal atau belum diambil.

- Shopee: [`get_return_list`](https://open.shopee.com/documents/v2/v2.returns.get_return_list?module=102&type=1) untuk daftar, lalu `get_reverse_tracking_info` untuk posisi paket yang masih berjalan. Jika barang diperiksa di gudang Shopee dulu, resi yang dipakai adalah resi dari Shopee ke penjual.
- TikTok Shop: [`/return_refund/202309/returns/search`](https://partner.tiktokshop.com/docv2/page/search-returns-202309) dengan scope `seller.return_refund.basic`. Toko sandbox di Development sudah menerima permintaan ini. Untuk Production, pastikan scope itu aktif di Partner Center. Otorisasi ulang tokonya jika scope baru ditambahkan.
- Pesanan retur yang belum ada di WMS dimasukkan ke antrean pesanan.
- Shopee **belum dinyalakan** sampai peringatan keamanan dari Shopee jelas. Untuk menyalakannya, buat migrasi berisi `update wms_private.return_sync_platforms set enabled = true where platform = 'shopee';`.
- Rincian `return_line_items` TikTok dan penomoran `page_no` Shopee yang dimulai dari 0 belum dipastikan dengan jawaban API sungguhan. Uji di sandbox sebelum dirilis.

Kedua API hanya dibaca. Tes dengan jawaban tiruan ada di `supabase/functions/tests/marketplace-returns.test.ts`.

## Data pengiriman dan cetak label

- Worker membaca tenggat kirim, catatan pembeli, layanan, kurir, dan paket beserta resinya dari detail pesanan. Resi Shopee diambil lewat `v2.logistics.get_tracking_number`. Data pengiriman yang tidak tersedia tidak menggagalkan pesanan. Pesanan lama terisi setelah disinkronkan ulang.
- Edge Function `shipping-label` menerima `POST` dari pengguna Admin Gudang, Owner, atau Super Admin, memeriksa role dan status pesanan, lalu mengembalikan PDF tanpa menyimpannya. Fungsi ini memeriksa JWT sendiri, jadi `verify_jwt` bernilai `false` di `supabase/config.json`.
- Shopee memakai `get_shipping_document_parameter`, `create_shipping_document`, `get_shipping_document_result`, dan `download_shipping_document`. TikTok Shop memakai `/fulfillment/202309/packages/{package_id}/shipping_documents` dengan jenis `SHIPPING_LABEL_AND_PACKING_SLIP` dan ukuran A6, sehingga label disertai daftar isi paket ([dokumentasi resmi](https://partner.tiktokshop.com/docv2/page/get-package-shipping-document-202309)). Fungsi label tidak mengatur pengiriman.
- Cetak massal memanggil fungsi yang sama sekali per paket, paling banyak tiga bersamaan, lalu menggabungkan PDF di browser dengan `pdf-lib`.
- Hanya worker yang memperbarui token. Jika token hampir habis, fungsi label mengantrekan pembaruan pesanan dan meminta operator mencoba lagi sekitar satu menit kemudian.
- Izin label perlu dikonfirmasi di kedua Partner Center. Untuk TikTok Shop, scope yang diperlukan adalah `seller.fulfillment.basic`. Toko perlu diotorisasi ulang bila izin ditambahkan. Kontrak API di atas disusun dari referensi pihak ketiga karena dokumentasi resmi tidak dapat dibuka saat pengembangan, jadi uji di sandbox sebelum dirilis.

## Atur pengiriman

Edge Function `arrange-shipment` adalah aksi tulis ke toko. Aturannya ada di [ADR-020](DECISIONS.md#adr-020--atur-pengiriman-dari-wms).

- Tanpa `choice`, fungsi hanya membaca pilihan pengiriman. Dengan `choice`, fungsi mengatur pengiriman satu paket. Keduanya memerlukan role Admin Gudang, Owner, atau Super Admin, toko yang sudah diizinkan, dan status READY_TO_SHIP (Shopee) atau AWAITING_SHIPMENT (TikTok Shop).
- Izin toko bawaannya mati di setiap lingkungan, termasuk setelah migrasi diterapkan ke Production. Owner atau Super Admin mengubahnya di **Toko Marketplace**.
- Shopee memakai `v2.logistics.get_shipping_parameter` dan `v2.logistics.ship_order`. Pilihan yang memerlukan isian selain alamat dan jadwal jemput tidak ditawarkan.
- Shopee menolak `package_number` pada pesanan yang tidak dipecah. WMS mengirim nomor paket lebih dulu, lalu mengulang tanpa nomor itu hanya setelah penolakan tersebut, sehingga pesanan yang dipecah selalu menyebut paketnya.
- TikTok Shop memakai [Ship Package](https://partner.tiktokshop.com/docv2/page/ship-package-202309) dengan scope `seller.fulfillment.basic`. `handover_method` tidak dikirim karena [tidak berpengaruh untuk pasar Asia Tenggara](https://partner.tokopedia.com/docv2/page/for-sea-market-partner-developer-parameters-handover-method-in-api-ship-package-and-batch-ship-package-will-be-useless).
- Setelah perintah dikirim, semua pesanan di paket itu diambil ulang segera dan satu menit kemudian agar status dan resinya masuk.
- Setiap permintaan tercatat di `shipment_arrangements` beserta pengguna, pilihan, dan hasilnya.

## Notifikasi saat aplikasi ditutup

1. Buat satu pasang kunci per lingkungan di terminal privat dengan `corepack pnpm dlx web-push@3.6.7 generate-vapid-keys`. Jangan memakai pasangan yang sama untuk Development dan Production.
2. Simpan `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, dan `VAPID_SUBJECT` di Edge Function Secrets. `VAPID_SUBJECT` berisi alamat `mailto:` atau URL HTTPS milik pengelola. Kunci privat tidak boleh masuk repository atau frontend.
3. Isi `VITE_VAPID_PUBLIC_KEY` pada build frontend dengan kunci publik yang sama, lalu build ulang.
4. Buka lonceng di tablet dan pilih **Aktifkan**. Di iPad, pasang WMS ke Layar Utama lebih dulu.

Worker mengirim push setiap kali berjalan. Tanpa ketiga secret itu, push dilewati, sedangkan lonceng dan toast tetap berfungsi. Mengganti kunci mengharuskan setiap perangkat mengaktifkan notifikasi lagi.

## Urutan rilis fitur 22 Desember 2026

1. Terapkan migrasi `20261222090000` sampai `20261223350200`.
2. Deploy `marketplace-worker`, `marketplace-authorization`, `shipping-label`, dan `arrange-shipment`.
3. Pasang secret VAPID, lalu terbitkan frontend.

Migrasi mengubah hasil `get_order_list`, `get_order_group_counts`, dan `get_seller_orders`. Terapkan migrasi sebelum frontend baru, di Development lebih dulu.

## Verifikasi lokal

Jalankan Supabase lokal, terapkan migrasi, lalu gunakan `corepack pnpm exec supabase functions serve --env-file supabase/functions/.env.local` untuk menguji endpoint lokal. Untuk fixture yang memakai Data API sungguhan, jalankan perintah berikut pada stack lokal kosong dengan `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` atau `SUPABASE_SECRET_KEYS`, serta `MARKETPLACE_TEST_PUBLISHABLE_KEY` dari stack uji. Uji membuat toko dan pesanan sintetis pada stack tersebut.

Jalankan `corepack pnpm exec supabase db query --file supabase/tests/marketplace-access.sql` untuk memeriksa pembatasan baca dan tulis di PostgreSQL.

```powershell
$env:MARKETPLACE_TEST_LOCAL = '1'
deno test --config supabase/functions/deno.json --allow-env --allow-net=127.0.0.1,localhost supabase/functions/tests/marketplace.test.ts
```

Realtime pada stack lokal menolak kunci `sb_publishable_` untuk koneksi WebSocket (`MalformedJWT`), jadi aplikasi lokal hanya diperbarui lewat polling. Uji realtime di Supabase Development.

Tes tersebut meninggalkan dua toko dan dua pesanan. Tes SQL `marketplace-catalog.sql` dan `order-status-groups.sql` memerlukan database tanpa data itu.
