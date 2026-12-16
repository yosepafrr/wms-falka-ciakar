# Penerimaan pesanan marketplace

## Endpoint pengembangan

Gunakan aplikasi marketplace dan toko uji. Setelah deployment Supabase Development disetujui, alamat dasarnya berbentuk `https://<project-ref>.supabase.co/functions/v1`. Daftarkan alamat HTTPS lengkap berikut setelah receiver berjalan.

| Platform    | Otorisasi pemilik toko              | Webhook dan izin                                                                                                 |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Shopee      | `/marketplace-authorization/shopee` | `/shopee-webhook` dengan **Order Status Push** (kode 3) dan izin `v2.order.get_order_detail`.                    |
| TikTok Shop | `/marketplace-authorization/tiktok` | `/tiktok-webhook` dengan **Order Status Change** (tipe 1), `seller.order.info`, dan `seller.authorization.info`. |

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
- Owner dan Super Admin bisa menyinkronkan satu produk dari halaman detail, hingga 50 produk pilihan, atau seluruh produk satu toko. Worker memindai daftar sesuai paginasi API lalu mengambil detail per produk. Data terakhir yang berhasil disimpan tetap tersedia jika pencarian atau detail produk gagal atau produk tidak lagi dikembalikan API.
- Untuk TikTok Shop, aktifkan **Product Basic** (`seller.product.basic`) dan otorisasi ulang toko jika izin belum ikut diberikan. Untuk Shopee, pastikan aplikasi bisa mengakses daftar produk, informasi dasar, dan daftar model produk. [TikTok Shop Search Products](https://partner.tiktokshop.com/docv2/page/6503081a56e2bb0289dd6d7d) · [Shopee Get Item List](https://open.shopee.com/documents/v2/v2.product.get_item_list?module=89&type=1)
- Pada lingkungan yang disetujui, terapkan migrasi `20261210000000_marketplace_catalog.sql`, deploy `marketplace-worker` terbaru, lalu verifikasi job `marketplace-order-worker` berjalan setiap menit dan terhubung ke Vault. Migrasi menambahkan `marketplace-catalog-daily` dengan `59 16 * * *`. Jadwal itu mengantrekan pembaruan pada 23.59 WIB bila `cron.timezone` menggunakan UTC. Verifikasi pengaturan tersebut dan riwayat kedua job sebelum mengandalkan jadwal otomatis.

## Tarik pesanan manual

Gunakan fitur ini saat webhook tidak terkirim, misalnya pada sandbox Shopee, atau untuk memulihkan pesanan setelah webhook gagal diterima.

- Owner atau Super Admin membuka **Toko Marketplace**, memilih rentang 1, 3, 7, atau 15 hari terakhir pada toko, lalu menekan **Tarik pesanan**. Batas 15 hari mengikuti batas rentang `v2.order.get_order_list` Shopee.
- `marketplace-worker` mengambil daftar pesanan per halaman berdasarkan waktu pembaruan pesanan: `v2.order.get_order_list` untuk Shopee dan **Search Orders** (`/order/202309/orders/search`) untuk TikTok Shop. Setiap pesanan masuk ke `wms_private.marketplace_events` dengan kunci `pull:<waktu permintaan>:<ID pesanan>`, lalu diproses seperti event webhook.
- Satu toko hanya punya satu permintaan aktif di `wms_private.order_pull_jobs`. Tarik ulang memproses pesanan dalam rentang itu lagi tanpa membuat pesanan ganda, dan versi yang lebih lama tidak menimpa versi yang lebih baru.
- Tarik pesanan, pemrosesan event, dan sinkronisasi katalog memakai slot pemrosesan yang sama agar token toko tidak di-refresh bersamaan. Kegagalan dicoba ulang dengan penundaan bertahap hingga enam percobaan, dan alasannya tampil di halaman toko.
- Untuk TikTok Shop, Search Orders memakai izin `seller.order.info` yang sudah diminta saat otorisasi.

## Verifikasi lokal

Jalankan Supabase lokal, terapkan migrasi, lalu gunakan `corepack pnpm exec supabase functions serve --env-file supabase/functions/.env.local` untuk menguji endpoint lokal. Untuk fixture yang memakai Data API sungguhan, jalankan perintah berikut pada stack lokal kosong dengan `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` atau `SUPABASE_SECRET_KEYS`, serta `MARKETPLACE_TEST_PUBLISHABLE_KEY` dari stack uji. Uji membuat toko dan pesanan sintetis pada stack tersebut.

Jalankan `corepack pnpm exec supabase db query --file supabase/tests/marketplace-access.sql` untuk memeriksa pembatasan baca dan tulis di PostgreSQL.

```powershell
$env:MARKETPLACE_TEST_LOCAL = '1'
deno test --config supabase/functions/deno.json --allow-env --allow-net=127.0.0.1,localhost supabase/functions/tests/marketplace.test.ts
```
