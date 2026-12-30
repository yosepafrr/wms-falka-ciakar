# Backlog WMS FALKA CIAKAR

Gunakan ID tugas saat membagi pekerjaan dan membuka PR. Kerjakan tugas yang ditugaskan. Gunakan kriteria selesai untuk verifikasi, lalu catat status, tautan PR, dan hasil pemeriksaan. Urutan ID mengikuti daftar awal tim. Dependensi menentukan pekerjaan yang perlu diselesaikan lebih dulu.

Sebelum menyerahkan hasil, developer atau AI agent yang mengerjakan tugas wajib memperbarui entri tugasnya di file ini. Centang kriteria yang sudah diverifikasi dan ubah status pada tabel menjadi **Selesai** setelah seluruh kriteria terpenuhi dan pemeriksaan yang relevan lulus. Jika tugas baru selesai sebagian, gunakan status **Dalam pengerjaan** atau **Menunggu keputusan** sesuai kondisi dan catat pekerjaan atau verifikasi yang tersisa di bawah tugas.

Baca [konteks proyek](PROJECT_CONTEXT.md), [aturan bisnis](BUSINESS_RULES.md), dan [keputusan tim](DECISIONS.md) sebelum mengerjakan tugas. Bahas keputusan yang masih terbuka dengan pemilik proses sebelum mengubah data atau hasil kerja gudang. Ikuti [AGENTS.md](../AGENTS.md) untuk batas perubahan dan verifikasi.

| ID                                                            | Tugas                                    | Status                                                           | Dependensi utama                          |
| ------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------- |
| [WMS-001](#wms-001--masuk-dan-daftar-dengan-email-dan-google) | Masuk dan daftar dengan email dan Google | Selesai                                                          | Sinkron dengan WMS-002                    |
| [WMS-002](#wms-002--role-dan-hak-akses)                       | Role dan hak akses                       | Dalam pengerjaan (finishing di akhir ketika fitur sudah lengkap) | Supabase Auth dan profil WMS              |
| [WMS-003](#wms-003--bom-produk-dan-rincian-di-daftar-pesanan) | BOM produk dan rincian di daftar pesanan | Dalam pengerjaan                                                 | Produk Master dan SKU                     |
| [WMS-004](#wms-004--notifikasi-pesanan-masuk-dan-pembatalan)  | Notifikasi pesanan masuk dan pembatalan  | Dalam pengerjaan                                                 | WMS-013, WMS-017, dan WMS-016             |
| [WMS-005](#wms-005--daftar-pesanan-batal)                     | Daftar pesanan batal                     | Selesai                                                          | WMS-017                                   |
| [WMS-006](#wms-006--penanda-harus-dikirim-hari-ini)           | Penanda harus dikirim hari ini           | Dalam pengerjaan                                                 | Batas kirim dari marketplace              |
| [WMS-007](#wms-007--daftar-produksi-dari-pemeriksaan-stok)    | Daftar produksi dari pemeriksaan stok    | Digantikan ADR-013 dan ADR-015                                   | WMS-002, WMS-003, dan keputusan stok      |
| [WMS-008](#wms-008--cetak-resi-dan-status-cetak)              | Cetak resi dan status cetak              | Dalam pengerjaan                                                 | Data pengiriman dan izin API label        |
| [WMS-009](#wms-009--koreksi-produk-pesanan-oleh-owner)        | Koreksi produk pesanan oleh owner        | Dalam pengerjaan                                                 | WMS-002 dan aturan koreksi                |
| [WMS-010](#wms-010--catatan-pembeli-di-detail-pesanan)        | Catatan pembeli di detail pesanan        | Dalam pengerjaan                                                 | Field dan izin API per platform           |
| [WMS-011](#wms-011--pengurutan-daftar-pesanan)                | Pengurutan daftar pesanan                | Dalam pengerjaan                                                 | Daftar pesanan dan pagination             |
| [WMS-013](#wms-013--pembaruan-data-realtime)                  | Pembaruan data realtime                  | Selesai                                                          | Pesanan di Supabase dan aturan akses      |
| [WMS-014](#wms-014--sinkronisasi-katalog-marketplace)         | Sinkronisasi katalog marketplace         | Dalam pengerjaan                                                 | Otorisasi toko dan Supabase Cron          |
| [WMS-015](#wms-015--tarik-pesanan-manual)                     | Tarik pesanan manual                     | Dalam pengerjaan                                                 | Otorisasi toko dan worker pesanan         |
| [WMS-016](#wms-016--pesanan-masuk-mulai-dari-perlu-dikirim)   | Pesanan masuk mulai dari Perlu Dikirim   | Dalam pengerjaan                                                 | WMS-017                                   |
| [WMS-017](#wms-017--normalisasi-status-pengiriman)            | Normalisasi status pengiriman            | Dalam pengerjaan                                                 | BR-03 dan status Shopee serta TikTok Shop |
| [WMS-018](#wms-018--stok-gudang-per-sku)                      | Stok gudang per SKU                      | Dalam pengerjaan                                                 | Produk Master dan BR-04                   |
| [WMS-019](#wms-019--antrian-packing)                          | Antrian packing                          | Dalam pengerjaan                                                 | WMS-018 dan WMS-017                       |
| [WMS-020](#wms-020--portal-seller)                            | Portal seller                            | Selesai                                                          | WMS-019                                   |
| [WMS-021](#wms-021--antrian-produksi)                         | Antrian produksi                         | Selesai                                                          | WMS-019                                   |
| [WMS-022](#wms-022--kelompok-status-daftar-pesanan)           | Kelompok status Daftar Pesanan           | Dalam pengerjaan                                                 | ADR-014                                   |
| [WMS-024](#wms-024--dasbor-gudang)                            | Dasbor gudang                            | Dalam pengerjaan                                                 | WMS-021 dan WMS-022                       |
| [WMS-025](#wms-025--atur-pengiriman-dari-wms)                 | Atur pengiriman dari WMS                 | Dalam pengerjaan                                                 | WMS-008                                   |
| [WMS-026](#wms-026--scan-resi-saat-packing)                   | Scan resi saat packing                   | Dalam pengerjaan                                                 | WMS-019                                   |
| [WMS-027](#wms-027--daftar-sku-yang-tidak-cocok)              | Daftar SKU yang tidak cocok              | Dalam pengerjaan                                                 | WMS-014                                   |
| [WMS-028](#wms-028--isi-paket-khusus-per-pesanan)             | Isi paket khusus per pesanan             | Dalam pengerjaan                                                 | WMS-009                                   |
| [WMS-029](#wms-029--barang-seller-dalam-pesanan-gudang)       | Barang seller dalam pesanan gudang       | Dalam pengerjaan                                                 | WMS-028                                   |
| [WMS-030](#wms-030--produk-seller-dan-usulan-isi-paket)       | Produk seller dan usulan isi paket       | Dalam pengerjaan                                                 | WMS-027, WMS-029                          |
| [WMS-031](#wms-031--produk-seller-di-ubah-isi-paket)          | Produk seller di Ubah isi paket          | Dalam pengerjaan                                                 | WMS-028, WMS-030                          |
| [WMS-032](#wms-032--admin-gudang-mengelola-pesanan)           | Admin Gudang mengelola pesanan           | Dalam pengerjaan                                                 | WMS-002, WMS-009, WMS-028                 |
| [WMS-033](#wms-033--filter-kesiapan-antrian-packing)          | Filter kesiapan Antrian Packing          | Dalam pengerjaan                                                 | ADR-011                                   |
| [WMS-034](#wms-034--dahulukan-pesanan)                        | Dahulukan pesanan                        | Dalam pengerjaan                                                 | WMS-033, ADR-028                          |
| [WMS-035](#wms-035--daftar-ambil-dan-daftar-potong-a4)        | Daftar ambil dan daftar potong A4        | Dalam pengerjaan                                                 | ADR-011, ADR-013, WMS-033                 |
| [WMS-036](#wms-036--penandaan-cetakan)                        | Penandaan cetakan                        | Dalam pengerjaan                                                 | WMS-035                                   |
| [WMS-037](#wms-037--pdf-cetakan-dan-daftar-centang)           | PDF cetakan dan daftar centang           | Dalam pengerjaan                                                 | WMS-036                                   |
| [WMS-038](#wms-038--daftar-jahit)                             | Daftar jahit                             | Dalam pengerjaan                                                 | WMS-021, WMS-037                          |
| [WMS-039](#wms-039--tim-produksi-dan-role-pic)                | Tim produksi dan role PIC                | Dalam pengerjaan                                                 | WMS-002, WMS-021, ADR-029                 |
| [WMS-040](#wms-040--menu-dan-beranda-pic-hanca)               | Menu dan beranda PIC Hanca               | Dalam pengerjaan                                                 | WMS-006, WMS-039                          |
| [WMS-041](#wms-041--menu-dan-beranda-pic-finishing)           | Menu dan beranda PIC Finishing           | Dalam pengerjaan                                                 | WMS-039, WMS-040                          |
| [WMS-042](#wms-042--terima-barang-retur)                      | Terima barang retur                      | Dalam pengerjaan                                                 | WMS-019, WMS-026, WMS-041                 |
| [WMS-043](#wms-043--penanda-pembeli-minta-batal)              | Penanda pembeli minta batal              | Dalam pengerjaan                                                 | WMS-034, WMS-040                          |
| [WMS-044](#wms-044--pesanan-manual)                           | Pesanan manual                           | Dalam pengerjaan                                                 | WMS-018, WMS-019, WMS-021                 |
| [WMS-045](#wms-045--pesanan-batal-otomatis-di-dasbor)         | Pesanan batal otomatis di Dasbor         | Dalam pengerjaan                                                 | WMS-024, WMS-040, ADR-033                 |
| [WMS-046](#wms-046--produk-master-dan-daftar-pesanan) | Produk Master dan Daftar Pesanan | Selesai | WMS-014, WMS-022 |
| [WMS-047](#wms-047--potong-manual-batalkan-tahap-dan-sku) | Potong manual, batalkan tahap, dan SKU | Dalam pengerjaan | WMS-007, ADR-034 |

Poin 8 dan 12 dari daftar awal membahas fitur yang sama dan ditangani bersama di **WMS-008**.

### WMS-001 — Masuk dan daftar dengan email dan Google

Pendaftaran email, rute konfirmasi, serta masuk dan pendaftaran melalui Google sudah diimplementasikan. Pengujian dengan akun sungguhan di Supabase Development masih menunggu [pengaturan Auth dan SMTP](../supabase/README.md#mengaktifkan-pendaftaran-melalui-email) serta [konfigurasi OAuth Google](../supabase/README.md#mengaktifkan-masuk-dan-daftar-melalui-google).

Lint, pemeriksaan tipe, dan build lulus. Uji browser dengan respons Supabase tiruan pada viewport 768 × 1024 dan 1024 × 768 mencakup validasi formulir, pendaftaran email aktif dan nonaktif, tautan konfirmasi berhasil dan kedaluwarsa, serta login email sebagai Guest. Uji Google mencakup pertukaran kode PKCE, persetujuan dibatalkan, kode ditolak, akun baru Guest, dan akun lama Owner.

Logo resmi Google pada tombol Masuk dan Daftar telah diperiksa di kedua orientasi tablet.

- [ ] Pengguna dapat mendaftar dan masuk dengan email serta memakai alur verifikasi email yang ditetapkan.
- [ ] Pengguna dapat masuk dengan Google. Login Google pertama membuat profil WMS dengan role `guest`.
- [ ] Akun baru melalui kedua metode mendapat role `guest`. Akun lama tetap bisa masuk dengan role yang sudah dimilikinya.
- [ ] Uji redirect lokal dan Development setelah menyiapkan [Auth email](../supabase/README.md#mengaktifkan-pendaftaran-melalui-email) dan [OAuth Google](../supabase/README.md#mengaktifkan-masuk-dan-daftar-melalui-google), termasuk login gagal atau dibatalkan.

### WMS-002 — Role dan hak akses

Migrasi WMS-002 menambahkan `guest` dan `super_admin` serta menerapkan batas akses di navigasi, rute, API, Edge Function, dan RLS. Tetapkan Super Admin awal melalui administrasi Supabase per lingkungan.

| Role          | Akses yang diminta                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Super Admin   | Semua fitur dan halaman, termasuk halaman khusus untuk mengubah role pengguna, misalnya dari Guest menjadi Owner.                        |
| Owner         | Semua fitur operasional, termasuk Kelola Produk dan koreksi produk pesanan. Halaman dan aksi khusus Super Admin dibatasi ke Super Admin. |
| Admin Gudang  | Dasbor tanpa koneksi toko, Daftar Pesanan termasuk atur pengiriman, cetak label, dan koreksi produk, serta WMS.                          |
| PIC Hanca     | Produksi: potong, serahkan ke penjahit, dan setor ke finishing, serta daftar potong dan daftar jahit (ADR-029).                          |
| PIC Finishing | Produksi: pemeriksaan di finishing saja (ADR-029).                                                                                       |
| Guest         | Halaman sambutan saja. Contoh copy yang diusulkan, “Halo! Selamat Datang, sayang sekali kamu guest, gabisa ngapa-ngapain wkwk :p”.       |

- [x] Pengguna baru menjadi Guest dan tidak memperoleh akses ke data operasional atau endpoint bisnis.
- [x] Super Admin dapat melihat pengguna dan mengubah role melalui halaman khusus. Pengguna lain tidak dapat menjalankan aksi itu secara langsung melalui API.
- [x] Verifikasi akses tiap role untuk halaman yang tersedia lewat menu, URL langsung, dan backend. Role pengguna yang sudah ada dipertahankan saat migrasi.
- [x] Pindahkan daftar ke halaman `/orders` dan jadikan halaman awal Admin Gudang. Sejak WMS-024, halaman awalnya adalah Dasbor. Navigasi Owner, Super Admin, dan Admin Gudang serta akses Guest dan pengguna anonim diuji di browser. Rincian, filter SKU, dan navigasi halaman pesanan lulus dengan API tiruan.
- [x] Tetapkan akun Super Admin awal di Supabase Development. RPC WMS mencegah Super Admin mengubah role akun sendiri.
- [x] Tampilkan status Email, Kata sandi, dan Google di Kelola Pengguna. Kombinasi metode masuk dan pembatasan Super Admin lulus pada fixture PostgreSQL lokal. Tampilan lulus uji tablet 768 × 1024 dan 1024 × 768 dengan respons API tiruan.
- [x] Uji masuk dengan akun Super Admin melalui browser yang terhubung ke Supabase Development.
- [x] Terapkan migrasi status metode masuk di Development dan verifikasi indikator dengan akun yang mendaftar melalui email dan Google.

Verifikasi lokal mencakup fixture PostgreSQL, Edge Function, dan browser dengan respons Supabase tiruan. Dua migrasi role serta Edge Function `marketplace-authorization` sudah diterapkan di Development. Tes perubahan role di Development lulus dan fixture dibatalkan pada akhir transaksi. Admin Gudang menggunakan Daftar Pesanan. Akses ke Daftar Produksi akan diterapkan saat WMS-007 tersedia.

Pengembangan setelah role awal stabil. Super Admin dapat membuat role baru dan mengatur izin tiap role. Buat tugas turunan setelah daftar izin per fitur dan batas perubahan role bawaan disepakati.

### WMS-003 — BOM produk dan rincian di daftar pesanan

- [x] Daftar Pesanan menampilkan foto, kode SKU kapital tebal tanpa awalan "SKU", varian, kuantitas, dan SKU komponen kapital tebal. Nama produk dan komponen tersedia di detail pesanan. Badge Paket dipakai di daftar, detail, dan katalog.

- [x] Badge **BOM Paket** pada baris berkomponen di Daftar Pesanan dan detail. Uji browser dengan data simulasi lulus pada 768 x 1024 (terang) dan 1024 x 768 (gelap).

Buat BOM (_Bill of Materials_) untuk SKU paket di Produk Master. Satu SKU paket merujuk ke komponen fisik dan kuantitas per paket. Tampilkan komponen dan checkbox ketersediaan pada baris produk di pesanan. Gunakan [ADR-008 dan ADR-009](DECISIONS.md) untuk identitas SKU dan ruang lingkup barang gudang.

- [x] Owner dapat mendefinisikan komponen untuk paket 2-in-1 dan 3-in-1. Kebutuhan komponen mengikuti kuantitas paket dalam pesanan.
- [x] Produk dan varian berbeda dalam satu pesanan tetap punya baris masing-masing. Checkbox diganti status ketersediaan otomatis per komponen sesuai [ADR-015](DECISIONS.md#adr-015--isi-paket-dan-kebutuhan-komponen).
- [x] Daftar menampilkan thumbnail, nama produk, jumlah, varian, SKU, status, layanan pengiriman, kurir, resi jika tersedia, serta tombol **Cetak Label**. Pencetakan aktual dikerjakan di WMS-008.
- [x] Isi paket diatur di **Kelola Produk → Produk Master → Ubah**. `supabase/tests/product-bundles.sql` lulus pada stack lokal. Pada 22 Desember 2026, pemecahan paket diperiksa di browser sampai Antrian Packing, Produksi, Stok Gudang, dan Stok Tersedia seller.
- [x] Uji keterbacaan di 768 × 1024 dan 1024 × 768. Tabel dipakai mulai lebar 1280 px, dan tablet landscape memakai kartu karena kolom produk terlalu sempit.
- [ ] Uji sentuh di tablet fisik dan urutan fokus keyboard secara menyeluruh sesuai [sistem desain](DESIGN_SYSTEM.md).
- [x] Uji dengan data sandbox di Development. Migrasi dan Edge Function terkait sudah diterapkan ke Development pada 22 Desember 2026. Isi komponen SKU paket yang sebenarnya diisi oleh Owner.

Rancangan awal menggunakan dua contoh pesanan berikut. Informasi pada kolom status, pengiriman, dan tindakan dapat dibagikan antarbaris bila berasal dari pengiriman yang sama.

| No. pesanan      | Produk, varian, dan SKU                                                                                                                                              | Status        | Pengiriman                                              | Komponen                   | Tindakan    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------- | -------------------------- | ----------- |
| `2612053SH1WR8V` | **[IMG] 2 IN 1 Rompi dan Celana Formal** ×1. Slimfit Berbahan Premium Elegan, Pakaian Kantor Outfit Wisuda, Pakaian Sidang Skripsi. Moka, M. `rc-p` / `rc-p-moka-m`. | Perlu Dikirim | Reguler (Cashless) · SPX Standard · `SPXID06474447198C` | Rompi ☐ · Celana ☐         | Cetak Label |
| `261205537MG1T4` | **[IMG] Jas Setelan Pria Slimfit** ×1. Paket 3 In 1 Rompi Blazer dan Celana Formal Model Kekinian. Hitam, XXL. `3in1-p` / `3in1-p-htm-xxl`.                          | Perlu Dikirim | Hemat Kargo · SPX Hemat · `SPXID06149197195C`           | Jas ☐ · Rompi ☐ · Celana ☐ | Cetak Label |
| `261205537MG1T4` | **[IMG] Jas Setelan Pria Slimfit** ×1. Paket 3 In 1 Rompi Blazer dan Celana Formal Model Kekinian. Coklat, L. `3in1-p` / `3in1-p-cmh-l`.                             | —             | —                                                       | Jas ☐ · Rompi ☐ · Celana ☐ | —           |

Nama toko tampil di setiap pesanan. Konfirmasi apakah dua SKU di contoh mewakili SKU induk dan SKU varian. WMS mencocokkan paket memakai SKU pada baris pesanan.

### WMS-004 — Notifikasi pesanan masuk dan pembatalan

- [x] Suara notifikasi baru saat WMS terbuka dan aktif setelah interaksi pengguna. Shopee dan TikTok Shop memakai MP3 masing-masing, satu kali per marketplace per kelompok. Uji Chrome dengan data simulasi lulus.

Sampaikan notifikasi saat pesanan pertama kali masuk Daftar Pesanan sesuai WMS-016 dan ketika pesanan berpindah ke status **Batal** sesuai WMS-017. Gunakan perubahan yang sudah diproses backend agar notifikasi mengikuti data pesanan di WMS.

- [x] Pengguna yang berhak menerima **Pesanan masuk** saat pesanan pertama kali berstatus **Perlu Dikirim** dan **Pesanan dibatalkan** saat pesanan yang pernah masuk **Perlu Dikirim** beralih ke **Batal**. Pesanan **Belum Dibayar** tidak memicu notifikasi **Pesanan masuk**.
- [x] WMS-004. Uji lokal pembatalan sebelum dan setelah Perlu Dikirim pada Shopee dan TikTok Shop lulus.
- [ ] Verifikasi migrasi `20261228170000_cancel_after_to_ship.sql` di Development.
- [x] Klik notifikasi membuka pesanan atau daftar yang sesuai.
- [x] Webhook berulang dan refresh halaman tidak membuat notifikasi duplikat untuk peristiwa yang sama.

- [x] Lonceng di bilah atas, toast, dan pengiriman Web Push terenkripsi diuji pada stack lokal dan tes Deno. Keputusan ada di [ADR-018](DECISIONS.md#adr-018--notifikasi-pesanan).
- [x] Kunci VAPID terpasang di Development sesuai [panduan marketplace](MARKETPLACE.md#notifikasi-saat-aplikasi-ditutup). Pada 23 Desember 2026, notifikasi **Pesanan masuk** dari pesanan sandbox TikTok Shop diterima di Chrome Windows melalui build lokal.
- [ ] Uji push di HP dan tablet melalui alamat HTTPS, termasuk membuka pesanan dari notifikasi dan notifikasi **Pesanan dibatalkan**. Pasang pasangan kunci VAPID terpisah untuk Production saat rilis.
- [x] Pada 22 Desember 2026, 11 pesanan sandbox (2 Shopee, 9 TikTok Shop) ditarik ulang di Development tanpa galat. Pembatalan pesanan yang sebelumnya aktif memunculkan **Pesanan dibatalkan** di lonceng.

- [x] Seller menerima notifikasi hanya dari tokonya sendiri. Pembatasan toko, status dibaca, dan pemisahan push lulus tes SQL dan Deno. Lonceng dan toast diperiksa di stack lokal pada 360×800 dan 768×1024.
- [x] Migrasi `20261223240000` dan `marketplace-worker` terpasang di Development pada 23 Desember 2026. Worker berjalan tanpa galat.
- [x] Uji push dengan akun Seller yang terhubung ke toko sandbox.

### WMS-005 — Daftar pesanan batal

- [x] Pengguna yang bisa mengakses daftar pesanan dapat melihat pesanan batal dan membuka detailnya.
- [x] Pemetaan status Shopee dan TikTok Shop mengikuti [BR-03](BUSINESS_RULES.md). Status asli marketplace tetap tersedia untuk penelusuran.
- [x] Pesanan batal tetap tersimpan. Dampaknya ke daftar kerja dan produksi mengikuti keputusan aturan pembatalan.
- [x] Tab **Pembatalan** dan detail pesanan batal diperiksa di browser pada 22 Desember 2026. Pemetaan mengikuti ADR-014 dan dampak produksi mengikuti ADR-013.
- [x] Pada 22 Desember 2026, 11 pesanan sandbox (2 Shopee, 9 TikTok Shop) ditarik ulang di Development tanpa galat. Seluruh pesanan kini batal dan tampil di tab **Pembatalan**. Detail salah satunya diperiksa di browser.

### WMS-006 — Penanda harus dikirim hari ini

- [x] Tampilkan penanda **Harus dikirim hari ini** untuk pesanan dengan tenggat yang relevan menurut waktu Asia/Jakarta.
- [x] Jika memakai aksen merah, sertakan label teks agar penanda tetap bisa dikenali melalui tampilan nonwarna.
- [x] Tenggat yang belum tersedia tidak ditampilkan sebagai kewajiban kirim hari ini. Verifikasi perilaku menjelang dan setelah tengah malam WIB.

- [x] Pesanan yang melewati tenggat menampilkan **Lewat batas kirim**. Pesanan batal atau sudah dikirim tidak diberi penanda. Pergantian hari WIB diuji di `supabase/tests/order-shipping.sql`.
- [x] `ship_by_date` Shopee cocok dengan tanggal batas kirim di Seller Center sandbox (24 Desember 2026).
- [x] Konfirmasi di toko sandbox bahwa `rts_sla_time` TikTok Shop sama dengan batas kirim di Seller Center.
- [x] Pada 22 Desember 2026, 11 pesanan sandbox (2 Shopee, 9 TikTok Shop) ditarik ulang di Development tanpa galat. Tenggat dari kedua marketplace terisi, tetapi semua pesanan sudah batal. Uji penanda pada pesanan sandbox yang masih aktif.

### WMS-007 — Daftar produksi dari pemeriksaan stok

> Catatan 22 Desember 2026: Rifal memutuskan pemeriksaan dan checkbox manual tidak diperlukan. Kekurangan komponen otomatis masuk antrian produksi (WMS-021) melalui [ADR-013](DECISIONS.md#adr-013--antrian-produksi-otomatis) dan [ADR-015](DECISIONS.md#adr-015--isi-paket-dan-kebutuhan-komponen). Kriteria di bawah disimpan sebagai catatan rencana awal.

Pada pagi hari Admin Gudang memeriksa ketersediaan fisik. Komponen yang siap dicentang di pesanan. Komponen yang terbukti tidak siap masuk daftar produksi dengan SKU dan kuantitas yang diperlukan.

- [ ] Admin dapat membedakan pemeriksaan yang belum selesai dari komponen yang sudah diperiksa dan perlu diproduksi.
- [ ] Daftar produksi menunjukkan komponen yang tidak siap beserta SKU, jumlah, dan pesanan sumber. Komponen yang siap dikecualikan.
- [ ] Verifikasi paket dengan komponen siap dan tidak siap dalam satu pesanan, perubahan hasil pemeriksaan, dan pesanan batal.

Konfirmasi kapan pemeriksaan dianggap selesai, kebutuhan sebagian tersedia, penggabungan SKU lintas pesanan, periode pemeriksaan, dan perlakuan pembatalan dengan [BR-01, BR-02, BR-04, dan BR-05](BUSINESS_RULES.md).

### WMS-008 — Cetak resi dan status cetak

- [ ] Pengguna yang berhak dapat membuka dokumen label Shopee atau TikTok Shop untuk dicetak.
- [x] Tampilkan status **Sudah dicetak** atau **Belum dicetak**, dan sediakan alur cetak ulang.
- [x] Aksi dan status merujuk pada pengiriman yang benar ketika satu pesanan punya lebih dari satu paket.
- [x] Dokumen yang belum tersedia atau gagal diambil menampilkan pesan yang dapat ditindaklanjuti.

- [x] Status berubah menjadi **Sudah dicetak** setelah pengguna memilih cetak dan PDF berhasil dibuat. Lihat [ADR-021](DECISIONS.md#adr-021--cetak-label-massal-dan-status-cetak-otomatis).
- [x] Label beberapa pesanan dapat dicetak sekaligus sebagai satu dokumen dari Daftar Pesanan. Pada 23 Desember 2026, penggabungan diuji dengan label sandbox Shopee dan TikTok Shop yang tersimpan, termasuk label gagal, percobaan ulang, dan tab yang diblokir, di 360 × 800, 768 × 1024, dan 1280 × 800 dengan jawaban fungsi tiruan.
- [x] Uji cetak massal di Development dengan pesanan sandbox. Label Shopee dan TikTok Shop sedikit berbeda ukuran (297 × 419 dan 298 × 420 poin), jadi periksa juga di printer gudang.
- [ ] Tinjauan Yoseo untuk ADR-021 dan dependensi baru `pdf-lib`.
- [x] Pada 22 Desember 2026, label asli Shopee sandbox untuk pesanan `261222JMPJXNW2` berhasil diambil lewat tombol **Cetak label** di Development. Resi dan status cocok dengan Seller Center.
- [x] Pada 22 Desember 2026, label asli TikTok Shop sandbox untuk pesanan `587966771011159845` berhasil diambil lewat tombol **Cetak label** di Development.
- [x] Label TikTok Shop memuat daftar isi paket. Pada 22 Desember 2026, `shipping-label` versi 2 di Development menghasilkan satu halaman A6 dengan nama produk, varian, SKU, dan jumlah gabungan untuk pesanan `587966771011159845` dan `587966815355111205`. Label Shopee `261222JMPJXNW2` sudah memuat rincian yang sama.
- [ ] Cetak label kedua marketplace di printer gudang, lalu periksa ukuran dan isinya.
- [x] Buat APK uji Cetak Falka untuk PDF dan label contoh. Build, tanda tangan APK, dan uji bitmap lokal lulus.
- [x] Pemilik proyek mengonfirmasi cetak lewat OTG pada XPAD 20 Pro dan XP-420B berhasil dengan APK awal.
- [x] Tambahkan pengiriman PDF terenkripsi dari WMS ke Cetak Falka 0.2, pratinjau gulir, tata letak landscape, dan pilihan warna. Build APK, verifikasi tanda tangan, uji bitmap dan dekripsi, simulasi browser, 43 skrip SQL lokal dengan PGlite, dan 13 tes Edge Function lulus.
- [x] WMS mengenali Android melalui informasi platform browser dan menyediakan tautan Buka PDF. Lint, build, dan simulasi Android dalam mode desktop serta Windows lulus.
- [x] WMS mengunggah PDF sebelum membuka Cetak Falka. Uji lokal untuk unggahan 256 KiB, pembukaan otomatis dan manual, serta kegagalan unggahan lulus.
- [ ] Verifikasi pengiriman di tablet setelah rilis fungsi dan frontend.
- [ ] Uji versi 0.2 di Development dengan tablet dan printer. Periksa pembukaan aplikasi dari WMS, label tunggal dan massal, rotasi, warna asli, ukuran, jarak, barcode, serta jalur PDF saat aplikasi tidak terpasang.
- [x] Tangani paket gabungan. Status cetak berlaku untuk semua pesanan dengan ID paket yang sama di satu toko, dan detail menampilkan pesanan yang digabung. Tes SQL dan alur browser lulus di stack lokal pada 22 Desember 2026.
- [x] `20261222140000_combined_packages.sql` diterapkan ke Development pada 22 Desember 2026. Pesanan TikTok Shop `587966771011159845` dan `587966815355111205` saling tampil sebagai satu paket.
- [ ] Konfirmasi izin API label di kedua Partner Center serta ukuran label printer gudang. TikTok Shop meminta A6 dan Shopee memakai label termal jika tersedia.
- [x] Tombol Buka Cetak Falka mengirim ulang PDF dengan ID baru setelah pemakaian pertama. Simulasi pembukaan ulang otomatis dan manual, lint, serta build lulus.
- [x] Panel cetak satuan dan massal memakai jarak 12 px antar tombol dan dari tepi bawah. Uji browser di 360 x 800, 768 x 1024, dan 1024 x 768 lulus.
- [ ] Uji buka ulang di tablet dengan label tunggal dan massal. Pastikan jumlah cetak tetap sama.
- [ ] Uji dengan data sandbox di Development. Migrasi dan Edge Function terkait sudah diterapkan ke Development pada 22 Desember 2026.

### WMS-009 — Koreksi produk pesanan oleh owner

- [x] Owner dan Super Admin dapat mengoreksi produk dalam pesanan sesuai ruang lingkup yang disetujui.
- [x] Guest dan Seller tidak dapat mengubah produk pesanan lewat UI ataupun backend. Admin Gudang semula juga dibatasi, lalu diizinkan lewat WMS-032.
- [x] Uji dampak koreksi terhadap SKU, komponen BOM, ketersediaan stok, dan daftar produksi.

- [x] Koreksi, pengembalian ke data asli, riwayat, dan penolakan tanpa alasan diuji di browser. Ketahanan saat sinkronisasi ulang diuji di `supabase/tests/order-corrections.sql`. Aturan ada di [ADR-016](DECISIONS.md#adr-016--koreksi-produk-pesanan).
- [x] Uji dengan data sandbox di Development. Migrasi dan Edge Function terkait sudah diterapkan ke Development pada 22 Desember 2026.

### WMS-010 — Catatan pembeli di detail pesanan

- [x] Pesan yang tersedia dari marketplace dapat dibaca di baris atau detail pesanan yang bersangkutan.
- [x] Pesanan tanpa pesan tetap bisa dibaca dengan normal. Hak akses mengikuti akses ke pesanan.
- [ ] Verifikasi contoh pesan asli dari tiap platform di sandbox. Field yang tidak dikirim sudah ditangani tanpa menolak pesanan. Kriteria awal: verifikasi contoh pesan dari tiap platform dan tangani keadaan ketika field tersebut tidak tersedia untuk toko atau izin tertentu.

### WMS-011 — Pengurutan daftar pesanan

- [x] Pengguna dapat memilih urutan daftar pesanan dan melihat pilihan yang sedang aktif.
- [x] Pengurutan berlaku pada seluruh hasil dan konsisten saat berpindah halaman.
- [x] Verifikasi gabungan pengurutan dengan filter SKU diproses dan daftar batal.

- [x] Pilihan urutan adalah pesanan terbaru (bawaan), terlama, dan batas kirim terdekat. Pesanan tanpa tenggat berada di akhir.
- [x] Uji dengan data sandbox di Development. Migrasi dan Edge Function terkait sudah diterapkan ke Development pada 22 Desember 2026.

### WMS-013 — Pembaruan data realtime

Perbarui data yang sedang dibuka melalui React ketika sinkronisasi backend menghasilkan pesanan baru atau perubahan pada pesanan yang ada. Gunakan mekanisme realtime Supabase dan pembaruan cache TanStack Query setelah pola akses dan kebutuhan event diperiksa.

- [x] Pesanan baru, perubahan status, dan pembatalan tampil pada halaman yang terbuka tanpa muat ulang manual.
- [x] Selaraskan data setelah koneksi pulih, pertahankan filter atau posisi yang relevan, dan cegah duplikat ketika event datang berulang atau berbarengan dengan fetch awal.
- [x] Pada 24 Desember 2026, koneksi Daftar Pesanan ke stack lokal diputus 20 detik di browser. Selama putus, dua pesanan dibatalkan dan satu pesanan masuk, lalu event beruntun dikirim saat koneksi pulih. Daftar benar kurang dari satu detik setelah pulih dan jumlahnya menyusul dalam 9 detik. Pencarian, halaman 2, dan posisi gulir bertahan tanpa pesanan ganda.
- [x] Siaran Supabase Realtime hanya menjadi pemicu. Data dibaca ulang dari RPC, dan polling lama tetap menjadi cadangan. Di stack lokal, pesanan baru dan toast tampil kurang dari satu detik setelah tersimpan.
- [x] Hak akses tetap berlaku saat menerima pembaruan. Pada 22 Desember 2026, di stack lokal, Admin Gudang menerima perubahan `orders`, akun Seller tidak menerima siaran, dan pengguna anonim ditolak. Data bisnis tetap di luar cache service worker sesuai [arsitektur](ARCHITECTURE.md).
- [x] Pada 22 Desember 2026, 11 pesanan sandbox (2 Shopee, 9 TikTok Shop) ditarik ulang di Development tanpa galat. Perubahan tampil di Daftar Pesanan kurang dari satu detik setelah tersimpan.

### WMS-014 — Sinkronisasi katalog marketplace

- [x] Antrekan pengambilan halaman katalog dan rincian produk setelah otorisasi toko baru. Simpan produk berdasarkan toko dan ID listing, beserta SKU varian di bawah produk. Fixture PostgreSQL dan tes adapter lulus.
- [x] Daftarkan jadwal pembaruan pukul 23.59 WIB (`59 16 * * *` untuk Cron UTC). Registrasi jadwal diperiksa dengan fixture Cron lokal.
- [x] Verifikasi pemisahan katalog per toko, baris yang dapat diperluas untuk SKU varian, halaman detail, dan sinkronisasi satu produk, pilihan produk, serta seluruh toko di browser. Lulus di 768 × 1024 dan 1024 × 768 dengan API tiruan, termasuk expand dengan keyboard.
- [x] Tambahkan opsi Semua toko dengan pencarian bersama dan kelompok katalog per toko. Perpindahan halaman toko, kembali dari detail, dan sinkronisasi yang dibatasi pada toko terkait lulus uji tablet dengan API tiruan.
- [x] Gunakan dropdown bersama untuk pemilihan toko dan filter Produk Master. Panel pilihan, penanda aktif, dan pengembalian fokus lulus uji tablet pada mode terang dan gelap.
- [x] Perbarui nama asli toko Shopee saat sinkronisasi penuh. Uji worker dengan API tiruan dan uji tampilan nama serta ID di Toko Marketplace dan nama pada dropdown katalog lulus di tablet.
- [x] Verifikasi izin dan bentuk respons kedua marketplace pada toko Development, lalu verifikasi worker dan jadwal harian di [panduan marketplace](MARKETPLACE.md#sinkronisasi-katalog-produk).
  - Pada 11 Desember 2026, worker Production menyelesaikan impor Shopee untuk satu toko. Sebanyak 46 produk dan 1.614 varian tersimpan, dengan antrean tuntas. Verifikasi kedua marketplace di Development dan eksekusi jadwal harian tetap tertunda.

### WMS-015 — Tarik pesanan manual

Owner dan Super Admin dapat menarik pesanan toko dari API marketplace untuk rentang 1–15 hari terakhir. Fitur ini dipakai untuk pengujian sandbox Shopee yang tidak mengirim webhook dan untuk memulihkan pesanan ketika webhook gagal diterima. Lihat [panduan marketplace](MARKETPLACE.md#tarik-pesanan-manual).

- [x] Antrean tarik pesanan per toko dengan pembatasan role, rentang maksimal 15 hari, retry bertahap, dan slot pemrosesan bersama dengan event serta katalog.
- [x] Adapter Shopee `get_order_list` dan TikTok Shop Search Orders membaca seluruh halaman. Tes Deno untuk paginasi, respons tidak valid, dan worker lulus.
- [x] Tombol, pilihan rentang, dan status di Toko Marketplace lulus uji tablet 768 × 1024 dan 1024 × 768 terhadap Supabase Development.
- [x] Di Supabase Development pada 16 Desember 2026, tarik 3 hari dari toko sandbox Shopee 225570636 menemukan 2 pesanan uji. Keduanya tersimpan lengkap dengan baris produk dan tampil di Daftar Pesanan.
- [x] Verifikasi TikTok Shop di Development. Setelah TTs Devshop1 diotorisasi ulang dengan aplikasi aktif pada 16 Desember 2026, tarik 3 hari menemukan 6 pesanan uji. Semuanya tersimpan dan tampil di Daftar Pesanan tanpa duplikat, termasuk pesanan yang juga diterima melalui webhook.
- [ ] Terapkan migrasi `20261216090000_marketplace_order_pull.sql` dan `marketplace-worker` di Production setelah disetujui, lalu tarik ulang pesanan TikTok yang tertolak webhook sejak 16 Desember 2026 pukul 12.36 WIB.
  - Riwayat lokal dan Development sudah cocok. Migrasi pembersihan logo `20261217100000_remove_marketplace_store_logos.sql` lulus uji PostgreSQL lokal dan muncul sebagai satu-satunya migrasi tertunda pada pratinjau Development. Review dan verifikasi setelah penerapan di Development masih tertunda.

### WMS-016 — Pesanan masuk mulai dari Perlu Dikirim

> Catatan 21 Desember 2026: menurut ADR-014, pesanan **Belum dibayar** kini tampil di Daftar Pesanan dalam kelompok sendiri. Notifikasi **Pesanan masuk** tetap baru muncul saat **Perlu Dikirim**. Ditinjau dan disetujui Yoseo pada 25 Desember 2026.

- [x] Mengikuti ADR-014 (disetujui Yoseo, 25 Desember 2026): pesanan **Belum Dibayar** tampil di Daftar Pesanan dalam kelompok sendiri, dan notifikasi **Pesanan masuk** baru muncul saat mencapai status **Perlu Dikirim**.
- [x] Setelah pesanan masuk daftar, tampilkan status terbarunya. Penanganan tampilan pesanan batal mengikuti WMS-005.
- [x] Verifikasi transisi **Belum Dibayar → Perlu Dikirim** untuk Shopee dan TikTok Shop. Konfirmasi penanganan jika status pertama yang diterima WMS sudah melewati **Perlu Dikirim**.
- [x] WMS-015. Prioritaskan webhook, gabungkan event yang siap untuk ID pesanan yang sama, dan ambil detail hingga 10 pesanan per toko. Uji lokal 44 skrip SQL, 18 tes Deno, lint, build, serta progres di tablet 768 x 1024 dan 1024 x 768 lulus.
- [x] Simulasi 564 pesanan sintetis dari empat toko. Pada interval Cron satu menit dan respons detail 300 ms, jumlah putaran turun dari 113 ke 12. Dengan respons 5 detik, turun dari 141 ke 15.
- [ ] Verifikasi migrasi `20261229090000_order_pull_batches.sql`, worker dan kedua webhook di Development. Ukur waktu API sandbox dan periksa hasil cetak resi, status, serta antrean ketika ada kegagalan parsial.

### WMS-017 — Normalisasi status pengiriman

> Catatan 21 Desember 2026: WMS-022 menerapkan pemetaan awal status ke kelompok Daftar Pesanan sesuai ADR-014. Gunakan pemetaan itu sebagai dasar label di detail pesanan.

- [x] Tampilkan label bahasa Indonesia yang konsisten untuk status Shopee dan TikTok Shop di Daftar Pesanan dan detail pesanan. Label awal mencakup **Belum Dibayar**, **Perlu Dikirim**, **Dikirim**, dan **Batal**. Daftar, detail, dan portal seller memakai label ADR-014.
- [ ] Pertahankan status asli marketplace untuk penelusuran. Sepakati padanan status lain, status asing, pembatalan, dan retur berdasarkan [BR-03](BUSINESS_RULES.md).
- [x] Verifikasi pemetaan menggunakan contoh status dari kedua marketplace, termasuk status yang belum dikenal.

### WMS-018 — Stok gudang per SKU

Fase 1 dari peta jalan stok, packing, portal seller, dan produksi. Gudang mencatat stok barang jadi di rak per SKU Produk Master melalui buku mutasi. Saldo hanya berubah lewat catatan **Masuk**, **Keluar**, atau **Opname**, sehingga setiap angka bisa ditelusuri asalnya. Lihat [panduan database](DATABASE.md#stok-gudang).

- [x] Migrasi `20261221090000_warehouse_stock.sql` membuat `stock_levels`, `stock_movements`, dan RPC `get_stock_levels`, `get_stock_movements`, serta `record_stock_movement`. Tabel tidak bisa dibaca atau diubah langsung dari browser. Stok tidak boleh negatif dan opname mencatat hasil hitung beserta selisihnya.
- [x] Halaman **Stok Gudang** (`/stock`, sekarang `/wms/stock`) untuk Admin Gudang, Owner, dan Super Admin berisi pencarian SKU atau nama, saldo di rak, panel catat mutasi, dan riwayat bertahap. SKU tanpa catatan tampil sebagai **Belum dicatat**, bukan nol.
- [x] `pnpm typecheck` dan `pnpm lint` lulus. Pada 21 Desember 2026, tampilan diuji di 768 × 1024 dan 1024 × 768 dengan API tiruan, dalam mode terang dan gelap. Cakupan uji meliputi daftar, panel, penolakan keluar melebihi stok, opname dengan selisih −3, riwayat, dan pengembalian fokus ke tombol pemicu.
- [x] Pada 21 Desember 2026, migrasi diterapkan ke Supabase Development dan tipe hasil `supabase gen types` cocok dengan `database.types.ts`. Uji dengan akun Super Admin pada SKU `kmj-htm-s` berhasil mencatat Masuk 5, menolak Keluar 10, dan mencatat Opname. Saldo akhir dikembalikan ke 0. Catatan uji ditandai `Uji WMS-018`, termasuk satu koreksi salah input yang tetap tersimpan di riwayat. Pengujian ini juga menemukan bahwa jumlah terbawa saat jenis catatan diganti. Form kini mengosongkan jumlah ketika jenis catatan berubah.
- [x] Pada 21 Desember 2026, `supabase/tests/warehouse-stock.sql` lulus pada stack lokal (Docker Desktop), bersama seluruh tes lain di `supabase/tests/`.
- [x] Uji halaman di Development dengan akun Admin Gudang dan Owner. Pengujian sejauh ini baru memakai akun Super Admin.
- [x] BR-06 diputuskan pada 21 Desember 2026 sebagai ADR-011.

### WMS-019 — Antrian packing

Fase 2. Admin gudang melihat pesanan yang sudah dibayar dan menunggu dikirim, diurutkan dari yang terlama, lalu menandainya sudah dipacking. Packing mengurangi stok rak. Lihat [ADR-011](DECISIONS.md#adr-011--stok-tersedia-dan-cadangan-pesanan) dan [panduan database](DATABASE.md#cadangan-dan-packing).

- [x] Migrasi `20261221100000_stock_packing_kinds.sql` dan `20261221100100_order_packing.sql` menambahkan cadangan pesanan, `order_packings`, `pack_order`, dan `unpack_order`.
- [x] Halaman **Antrian Packing** (`/packing`, sekarang `/wms/packing`) dengan tab **Menunggu packing** dan **Sudah dipacking**. Pesanan yang belum tertutup stok rak menampilkan kekurangan dan tahap produksinya, dan tombol packing nonaktif.
- [x] Stok Gudang menampilkan **Di rak**, **Dipesan**, dan **Tersedia**.
- [x] Pada 21 Desember 2026, migrasi diterapkan ke Development. Siklus diuji dengan akun Super Admin pada pesanan TikTok `587635833191958309`: Masuk 1, pesanan berubah menjadi **Siap dipacking**, ditandai sudah dipacking, packing dibatalkan, lalu stok dikembalikan ke 0. Riwayat stok mencatat Packing −1 dan Batal packing +1 dengan nomor pesanan.
- [x] Pada 21 Desember 2026, `supabase/tests/order-packing.sql` lulus pada stack lokal (Docker Desktop), bersama seluruh tes lain di `supabase/tests/`.
- [x] Antrian menandai pesanan yang harus disatukan dalam satu paket dan pasangannya yang sudah dipacking. Pada 23 Desember 2026, `supabase/tests/packing-combined.sql` dan uji browser di 360 × 800, 768 × 1024, dan 1280 × 800 lulus di stack lokal.
- [x] Pada 23 Desember 2026, migrasi `20261223090000_packing_combined_packages.sql` diterapkan di Development.
- [x] Periksa penanda paket gabungan di halaman Packing Development dengan pesanan sandbox yang memakai SKU gudang.
- [ ] Selaraskan daftar status menunggu packing dengan WMS-017 dan BR-03.
- [x] Uji dengan akun Admin Gudang dan Owner.

### WMS-020 — Portal seller

Fase 3. Seller memiliki satu toko atau lebih dan hanya melihat pesanan dari tokonya, status packing, tahap produksi, serta stok tersedia. Lihat [ADR-012](DECISIONS.md#adr-012--akun-seller-pemilik-toko).

- [x] Migrasi `20261221110000_seller_role.sql` dan `20261221110100_seller_portal.sql` menambahkan role `seller`, `store_sellers`, dan RPC portal seller.
- [x] Halaman **Pesanan Toko Saya** (`/seller`) dan **Stok Tersedia** (`/seller/stock`) untuk seller, serta **Kelola Seller** (`/sellers`) untuk Super Admin. Seller diarahkan keluar dari halaman gudang.
- [x] Migrasi diterapkan ke Development pada 21 Desember 2026. Halaman Kelola Seller memuat tiga toko Development.
- [x] Pada 21 Desember 2026, akun seller uji dibuat di Development dan ditautkan ke toko TTs Devshop1 melalui Kelola Pengguna dan Kelola Seller. Seller hanya melihat tiga pesanan toko tersebut, ringkasan 3 menunggu packing dan 1 toko, tahap **Antrian potong** pada pesanan yang kurang stok, serta Stok Tersedia `kmj-htm-s` **Habis**. Halaman `/production` dan `/stock` mengarahkan seller kembali ke `/seller`, sedangkan `/sellers` menampilkan akses ditolak.
- [x] Pesanan yang tidak berisi SKU gudang tampil sebagai **Tidak diproses gudang** dan tidak dihitung di ringkasan menunggu packing. Migrasi `20261221130000_seller_not_warehouse_status.sql` lulus tes lokal, diterapkan ke Development pada 21 Desember 2026, dan dicek dengan akun seller di 768 × 1024 dan 1024 × 768.
- [x] Pada 21 Desember 2026, `supabase/tests/seller-portal.sql` lulus pada stack lokal (Docker Desktop), bersama seluruh tes lain di `supabase/tests/`.

### WMS-021 — Antrian produksi

Fase 4. Pesanan yang tidak tertutup stok rak atau finishing otomatis masuk antrian produksi: potong digabung per SKU, jahit mengikuti prioritas pesanan terlama, finishing, lalu rak. Lihat [ADR-013](DECISIONS.md#adr-013--antrian-produksi-otomatis) dan [panduan database](DATABASE.md#produksi).

- [x] Migrasi `20261221120000_production_stock_kind.sql` dan `20261221120100_production_queue.sql` menambahkan saldo dan riwayat tahap produksi, antrian turunan, dan `record_production`.
- [x] Halaman **Produksi** (`/production`, sekarang `/wms/production`) dengan tab **Antrian potong**, **Antrian jahit**, **Sedang dijahit**, dan **Finishing**. Potongan tanpa pesanan ditampilkan terpisah.
- [x] Antrian packing dan portal seller menampilkan tahap produksi setiap pesanan.
- [x] Pada 21 Desember 2026, migrasi diterapkan ke Development. Siklus diuji dengan akun Super Admin pada pesanan TikTok `587635833191958309`: pesanan masuk **Antrian potong** 1 pcs, lalu dicatat potong, masuk **Antrian jahit** sesuai pesanan, mulai jahit, setor ke finishing, dan masuk rak. Antrian packing menampilkan tahap **Dijahit** dan **Finishing**, lalu **Siap dipacking**. Stok rak dikembalikan ke 0 dengan catatan `Uji WMS-021`.
- [x] Portal seller menampilkan tahap produksi. Diuji dengan akun seller pada 21 Desember 2026.
- [x] Pada 21 Desember 2026, `supabase/tests/production-queue.sql` lulus pada stack lokal (Docker Desktop), bersama seluruh tes lain di `supabase/tests/`.

### WMS-022 — Kelompok status Daftar Pesanan

Daftar Pesanan dikelompokkan menjadi **Belum dibayar**, **Siap dikirim**, **Sudah dipacking**, **Dikirim**, **Selesai**, **Dibatalkan**, **Gagal kirim**, **Pengembalian**, dan **Lainnya** dari status asli marketplace. Lihat [ADR-014](DECISIONS.md#adr-014--kelompok-status-daftar-pesanan).

- [x] Migrasi `20261221140000_order_status_groups.sql` menambahkan `wms_private.order_status_group`, RPC `get_order_list`, dan `get_order_group_counts`. Seller tidak dapat membacanya.
- [x] Daftar Pesanan menampilkan tombol kelompok beserta jumlahnya, label kelompok di setiap pesanan, status asli marketplace, dan filter **SKU diproses**.
- [x] `supabase/tests/order-status-groups.sql` dan seluruh tes lain lulus pada stack lokal. `pnpm typecheck` dan `pnpm lint` lulus.
- [x] Pada 21 Desember 2026, migrasi diterapkan ke Development dan diperiksa di 768 × 1024 dan 1024 × 768: 12 pesanan, 5 Siap dikirim, dan 7 Dibatalkan.
- [x] Tampilan Daftar Pesanan mengikuti contoh dari Rifal: tab bergaris bawah **Semua**, **Belum Bayar**, **Perlu Dikirim**, **Dikirim**, **Selesai**, **Pengantaran Gagal**, **Pengembalian/Refund**, dan **Pembatalan** beserta jumlahnya. Ada juga pencarian ID pesanan atau produk, pilihan toko, filter platform, status **Perlu Diproses** (belum atur pengiriman), **Telah Diproses** (sudah atur pengiriman, belum dipacking), dan **Sudah Dipacking** di tab Perlu Dikirim (migrasi `20261221160000_order_arranged_group.sql`), urutan tanggal, tabel di landscape, kartu di portrait, serta tombol **Sinkronisasi Data** (3 hari terakhir) untuk Owner dan Super Admin. Migrasi `20261221150000_order_list_filters.sql` lulus tes lokal dan diterapkan ke Development pada 21 Desember 2026. Diperiksa di 768 × 1024 dan 1024 × 768, mode terang dan gelap.
- [x] Kolom **Pengiriman** menampilkan layanan, kurir, resi, dan status cetak per paket. Lihat WMS-003 dan WMS-008.
- [x] Pilihan massal (checkbox) dipakai untuk atur pengiriman dan cetak label. Lihat WMS-008 dan WMS-025.
- [ ] HPP, Escrow, dan Profit dari contoh belum dibuat. Tentukan kebutuhannya sebagai tugas terpisah. Pesanan manual dikerjakan di WMS-044.
- [ ] Tinjauan Yoseo atas perubahan WMS-016 dan WMS-017.
- [x] Kelompok Pengantaran Gagal dan Pengembalian juga diisi dari data retur marketplace dan penerimaan di gudang. Aturannya ada di ADR-014. Pada 24 Desember 2026, `supabase/tests/order-return-groups.sql` dan seluruh tes SQL lain lulus di stack lokal. Tab dan detailnya diperiksa di browser pada 360 × 800, 768 × 1024, dan 1024 × 768.
- [x] Baris pesanan mengikuti lebar ruang yang tersedia, sehingga nama produk tetap terbaca di 768 × 1024 saat sidebar dibuka.
- [x] Rifal mengonfirmasi aturan perpindahan kelompok di ADR-014 pada 24 Desember 2026.
- [x] Migrasi `20261224100000_order_return_groups.sql` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal.
- [ ] Cocokkan kelompok retur dengan retur sandbox. Data retur Shopee menunggu pengambilannya dinyalakan (WMS-042).

### WMS-023 — Menu WMS dengan sub tab

Status: **Selesai**

Antrian Packing, Produksi, dan Stok Gudang disatukan menjadi satu menu **WMS** di navigasi utama agar navigasi lebih sederhana (permintaan Rifal, 21 Desember 2026).

- [x] Navigasi bawah di tablet portrait dan landscape. Uji browser dengan profil tiruan, sentuhan, menu Lainnya dan Escape lulus di 768 x 1024, 1024 x 768, 1280 x 800, dan 1366 x 1024. Sidebar desktop diperiksa di 1440 x 900.

- [x] Menu **WMS** (`/wms`) membuka sub tab **Antrian Packing** (`/wms/packing`), **Produksi** (`/wms/production`), dan **Stok Gudang** (`/wms/stock`). `/wms` langsung membuka Antrian Packing.
- [x] Alamat lama `/packing`, `/production`, dan `/stock` dialihkan ke alamat baru. Hak akses tetap sama (Admin Gudang, Owner, Super Admin).
- [x] `pnpm typecheck` dan `pnpm lint` lulus. Diperiksa di 768 × 1024 dan 1024 × 768.

### WMS-024 — Dasbor gudang

Status: **Dalam pengerjaan**

Dasbor menunjukkan pekerjaan gudang hari ini dan setiap angkanya membuka daftar terkait (permintaan Rifal, 22 Desember 2026).

- [x] Bagian **Perlu perhatian**, **Pesanan perlu dikirim**, **Produksi dan stok**, **Pesanan masuk 7 hari terakhir**, dan **Koneksi toko**. Lihat [panduan database](DATABASE.md#dasbor).
- [x] Admin Gudang dapat membuka dasbor tanpa bagian Koneksi toko, dan dasbor menjadi halaman pertamanya setelah masuk. Seller tetap diarahkan ke portalnya.
- [x] Daftar Pesanan menerima saringan `attention` dan `stage` dari alamat, Produksi menerima `tab`, dan Stok Gudang menerima `q`.
- [x] Migrasi `20261222150000_dashboard_summary.sql`, `supabase/tests/dashboard-summary.sql`, seluruh tes lain, dan build lulus di stack lokal. Diperiksa di 360 × 800, 768 × 1024, 1024 × 768, dan 1280 × 800.
- [x] Pada 22 Desember 2026, migrasi diterapkan ke Development. Dengan enam pesanan sandbox, jumlah tahap dan perhatian di dasbor sama dengan Daftar Pesanan. Pesanan sandbox belum memakai SKU gudang, jadi angka produksi dan stok baru diuji dengan data contoh lokal.
- [ ] Tinjauan Yoseo.

### WMS-025 — Atur pengiriman dari WMS

- [x] 29 Desember 2026. Tahap, perhatian, risiko batal otomatis (WMS-045), dan grafik harian mengikuti filter SKU gudang Daftar Pesanan. Tes lokal lulus untuk pesanan campuran, SKU nonaktif, dan SKU tanpa master.

Status: **Dalam pengerjaan**

Admin mengatur pengiriman satu atau beberapa pesanan Shopee dan TikTok Shop tanpa membuka Seller Center (permintaan Rifal, 22 Desember 2026). Lihat [ADR-020](DECISIONS.md#adr-020--atur-pengiriman-dari-wms).

- [x] Tombol **Atur pengiriman** pada pesanan dan detailnya, serta pilihan massal per halaman. Paket gabungan hanya dikirim sekali.
- [x] Pilihan jadwal jemput atau antar ke counter untuk Shopee, dengan hasil dan alasan penolakan per paket.
- [x] Izin per toko yang bawaannya mati. Penolakan tanpa izin, untuk role lain, dan untuk status lain lulus di `supabase/tests/shipment-arrangement.sql` dan tes Edge Function.
- [x] Tampilan diperiksa di 360 × 800, 768 × 1024, dan 1280 × 800 dengan jawaban marketplace tiruan.
- [x] Pada 22 Desember 2026, migrasi `20261222160000_shipment_arrangement.sql` dan `arrange-shipment` versi 1 dipasang di Development. Permintaan tanpa sesi ditolak dengan 401, dan permintaan pilihan pengiriman untuk tiga pesanan sandbox Shopee ditolak karena tokonya belum diizinkan.
- [x] Pada 22 Desember 2026, pesanan sandbox Shopee `261222JMQU0HY8` diatur dari WMS di Development dengan `arrange-shipment` versi 2. Status menjadi PROCESSED dan resinya masuk pada pembaruan kedua, kurang dari dua menit setelah perintah dikirim. Versi 1 ditolak karena menyertakan `package_number` pada pesanan yang tidak dipecah.
- [x] Label pesanan Shopee tersebut terbuka dari WMS dengan nomor pesanan, isi, dan batas kirim yang sesuai. Label sandbox menampilkan nomor pesanan di barcode dan tidak memuat nomor resi.
- [ ] Pastikan label dari toko live memuat nomor resi sebelum dipakai di gudang.
- [x] Pada 22 Desember 2026, pesanan sandbox Shopee `261222JMJM3YMB` dan `261222JMHDY2MQ` diatur sekaligus dari WMS dengan cara dijemput. Status keduanya menjadi PROCESSED dan resinya masuk kurang dari dua menit kemudian.
- [x] Atur pengiriman satu pesanan sandbox Shopee dengan cara antar ke counter.
- [x] Atur pengiriman satu pesanan sandbox TikTok Shop, lalu pastikan status, resi, dan labelnya masuk.
- [ ] Tinjauan Yoseo untuk skema, izin per toko, dan ADR-020.

### WMS-026 — Scan resi saat packing

Admin memindai label untuk membuka isi paket, mencocokkan barang, lalu menandainya dipacking. Lihat [ADR-023](DECISIONS.md#adr-023--scan-label-saat-packing).

- [x] Nomor resi, nomor paket, atau nomor pesanan membuka paket beserta pesanan gabungannya. Panel menampilkan pesanan batal, sudah dipacking, tidak menunggu dikirim, tanpa SKU gudang, dan kurang stok.
- [x] Barang dicocokkan dengan ketukan atau scan SKU. Kelebihan jumlah, barang yang salah, dan paket yang belum ditandai diberi peringatan.
- [x] Pada 23 Desember 2026, `supabase/tests/scan-packing.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan ketikan alat scan tiruan dan kamera tiruan lulus di 360 × 800, 768 × 1024, dan 1280 × 800.
- [x] Pada 23 Desember 2026, migrasi `20261223130000_scan_packing.sql` diterapkan di Development.
- [ ] Uji dengan alat scan dan kamera tablet gudang pada label asli Shopee dan TikTok Shop. Pastikan isi barcode label toko live dikenali.
- [ ] Tinjauan Yoseo.

### WMS-027 — Daftar SKU yang tidak cocok

SKU dibuat di Produk Master, lalu seller memakai SKU yang sama di tokonya sesuai ADR-008. Rifal menegaskan alur ini pada 23 Desember 2026 dan tidak memilih pemasangan SKU per seller. Owner dan Super Admin memakai daftar ini untuk menemukan varian yang belum mengikuti.

- [x] Tab **SKU tidak cocok** di Kelola Produk menampilkan varian yang SKU-nya kosong, beda penulisan beserta SKU yang benar, atau tidak ada di Produk Master. Daftar dapat disaring per toko dan masalah.
- [x] Daftar satu toko dapat disalin untuk seller. Tombol salin tidak tersedia untuk **Semua toko** agar data toko seller lain tidak ikut terkirim.
- [x] Pada 23 Desember 2026, `supabase/tests/unmatched-skus.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan data contoh lulus di 360 × 800, 768 × 1024, dan 1280 × 800.
- [x] Pada 23 Desember 2026, migrasi `20261223150000_unmatched_skus.sql` diterapkan di Development dan daftar dibuka dengan katalog toko sandbox.
- [ ] Tinjauan Yoseo.

### WMS-028 — Isi paket khusus per pesanan

Pembeli setelan dan 3 in 1 sering meminta ukuran celana berbeda lewat catatan. Aturannya ada di ADR-024.

- [x] Detail pesanan memiliki **Ubah isi paket** pada baris paket untuk Owner dan Super Admin. Barang dapat diganti, ditambah, dihapus, atau dikembalikan ke isi bawaan.
- [x] Stok, packing, scan, dan produksi memakai isi khusus tanpa mengubah Produk Master atau pesanan lain. Perubahan tercatat di riwayat koreksi.
- [x] Pada 23 Desember 2026, `supabase/tests/order-bundle-contents.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan data contoh lulus di 360 × 800, 768 × 1024, dan 1280 × 800.
- [x] Pada 23 Desember 2026, migrasi `20261223170000_order_bundle_contents.sql` diterapkan di Development.
- [x] Coba dengan pesanan sandbox berisi SKU paket. Produk Master Development belum memiliki SKU paket.
- [ ] Tinjauan Yoseo.

### WMS-029 — Barang seller dalam pesanan gudang

Sebagian pesanan berisi barang gudang dan barang milik seller, misalnya jas dan kemeja batik. Aturannya ada di ADR-025.

- [x] Produk Master dapat menandai SKU sebagai **Barang seller** dan memasukkannya ke isi paket tanpa memengaruhi stok atau produksi.
- [x] Antrian Packing, scan resi, dan detail pesanan menampilkan barang seller. Packing ditolak di server sebelum semuanya ditandai diterima.
- [x] Portal seller memiliki daftar **Kirim ke gudang** beserta batas kirim, terbatas pada toko seller itu.
- [x] Pada 23 Desember 2026, `supabase/tests/seller-goods.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan data contoh lulus di 360 × 800, 768 × 1024, dan 1280 × 800.
- [x] Pada 23 Desember 2026, migrasi `20261223190000_seller_goods.sql` diterapkan di Development.
- [x] Coba dengan pesanan sandbox campuran.
- [ ] Tinjauan Yoseo, termasuk rincian ADR-025.

### WMS-030 — Produk seller dan usulan isi paket

Owner tidak mengetahui semua produk seller, jadi seller menentukannya dari katalog tokonya. Aturannya ada di ADR-026.

- [x] Portal seller memiliki halaman **Produk Saya** untuk menandai produk sendiri, per varian atau per produk, dan mengusulkan isi paket campuran.
- [x] Kelola Produk memiliki tab **Usulan paket** untuk menyetujui atau menolak. Filter **Ditandai milik seller** di SKU tidak cocok dapat menghapus tanda yang keliru.
- [x] Paket yang disetujui berlaku untuk pesanan toko itu saja, termasuk pesanan yang sudah masuk dan belum dipacking.
- [x] Pada 23 Desember 2026, `supabase/tests/seller-products.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan data contoh lulus untuk seller di 360 × 800 dan 768 × 1024, serta untuk Owner di 1280 × 800.
- [x] Migrasi `20261223210000_seller_products.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi dan RLS sudah diperiksa.
- [x] Coba dengan akun seller dan katalog sandbox.
- [ ] Tinjauan Yoseo.

### WMS-031 — Produk seller di Ubah isi paket

Pembeli dapat meminta barang gudang diganti barang seller, misalnya rompi diganti kemeja batik. Aturannya ada di ADR-024 dan ADR-026.

- [x] Pencarian di **Ubah isi paket** memuat barang gudang dan produk yang ditandai seller, khusus dari toko pesanan itu.
- [x] Nama barang seller yang belum ada di daftar dapat diketik langsung.
- [x] Pada 23 Desember 2026, `supabase/tests/order-seller-products.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan data contoh lulus untuk formulir di 360 × 800 dan 768 × 1024, serta Antrian Packing di 1280 × 800.
- [x] Migrasi `20261223220000_order_seller_products.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi sudah diperiksa.
- [x] Coba dengan pesanan sandbox.
- [ ] Tinjauan Yoseo.

### WMS-032 — Admin Gudang mengelola pesanan

Atur pengiriman, cetak label, dan scan packing sudah terbuka untuk Admin Gudang sejak awal. Tugas ini membuka koreksi produk dan isi paket. Aturannya ada di ADR-027.

- [x] Admin Gudang dapat mengoreksi SKU dan jumlah serta mengubah isi paket per pesanan. Guest dan Seller tetap ditolak.
- [x] Admin Gudang tetap tidak dapat membaca atau mengubah Produk Master secara langsung, dan `/products` tetap ditolak.
- [x] Pada 23 Desember 2026, seluruh tes SQL lulus di stack lokal. Dengan akun Admin Gudang dan data contoh, ubah isi paket dan ganti SKU lulus di 768 × 1024, dan scan sampai dipacking lulus di 360 × 800. Tombol atur pengiriman dan cetak label tampil, tetapi pengirimannya ke marketplace tidak diuji.
- [x] Migrasi `20261223230000_warehouse_admin_corrections.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi sudah diperiksa.
- [x] Coba dengan akun Admin Gudang di Development.
- [ ] Tinjauan Yoseo.

### WMS-033 — Filter kesiapan Antrian Packing

Tab **Menunggu packing** memisahkan pesanan yang barangnya lengkap dan yang belum (permintaan Rifal, 23 Desember 2026). Pembagian stok tetap mengikuti [ADR-011](DECISIONS.md#adr-011--stok-tersedia-dan-cadangan-pesanan).

- [x] Filter **Semua**, **Siap dipacking**, dan **Belum siap** menampilkan jumlah pesanan. Filter dihitung di server untuk seluruh antrian, bukan hanya halaman yang tampil.
- [x] Pesanan siap jika semua barang gudang tertutup stok rak dan semua barang seller sudah diterima. Pesanan satu paket baru siap setelah pasangannya lengkap.
- [x] Stok yang sudah menjadi bagian pesanan lama tidak dipakai pesanan baru. `supabase/tests/packing-readiness.sql` memakai contoh 3 in 1 tanpa celana dan pesanan jas saja. Seluruh tes SQL lulus di stack lokal.
- [x] Uji browser dengan data contoh lulus di 360 × 800 dan 768 × 1024.
- [x] Migrasi `20261223250000_packing_readiness.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi sudah diperiksa.
- [x] Mendahulukan pesanan diputuskan di [ADR-028](DECISIONS.md#adr-028--dahulukan-pesanan) dan dikerjakan di WMS-034.
- [ ] Tinjauan Yoseo.

### WMS-034 — Dahulukan pesanan

Admin dapat memakai stok pesanan lama yang belum lengkap untuk pesanan yang bisa dikirim lebih dulu. Aturannya ada di ADR-028.

- [x] Admin Gudang, Owner, dan Super Admin dapat mendahulukan pesanan dengan alasan wajib dan membatalkannya sebelum dipacking. Guest dan Seller ditolak di server.
- [x] Stok pesanan yang sudah siap dan giliran pesanan lain tidak berubah. Pesanan lama dapat didahulukan kembali setelah barangnya lengkap.
- [x] Seller pesanan asal melihat alasan tanpa data toko lain.
- [x] Pada 23 Desember 2026, `supabase/tests/order-priority.sql` lulus bersama seluruh tes SQL lain di stack lokal. Uji browser dengan akun Admin Gudang dan Seller contoh lulus di 360 × 800. Formulirnya juga diperiksa di 768 × 1024.
- [x] Migrasi `20261223260000_order_priority.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi dan tabel sudah diperiksa.
- [x] Coba dengan pesanan sandbox.
- [x] Pesanan satu paket TikTok Shop yang sama-sama belum lengkap dapat didahulukan sekaligus setelah admin memastikan itu bukan pesanan ganda. Jika stoknya tidak cukup untuk seluruh paket, tidak ada stok yang dipindahkan. Prioritasnya dibatalkan bersama.
- [x] Pesanan dengan isi, waktu, dan toko yang sama tidak digabung jika ID paketnya berbeda. Pembatalan satu pesanan tidak mengubah pesanan lain, termasuk di paket gabungan, dan panel scan tidak lagi meminta pesanan batal ikut disatukan.
- [x] Pada 24 Desember 2026, `supabase/tests/order-priority-combined.sql`, `supabase/tests/duplicate-order-cancel.sql`, dan seluruh tes SQL lain lulus di stack lokal. Formulirnya diperiksa di 360 × 800 dan 768 × 1024. Simpan, pembatalan salah satu pesanan, dan scan paketnya dicoba di 1024 × 768.
- [x] Rifal mengonfirmasi aturan paket gabungan di ADR-028 pada 24 Desember 2026.
- [x] Migrasi `20261224110000_combined_order_priority.sql` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal.
- [x] Coba dengan pesanan sandbox yang digabung, termasuk membatalkan salah satunya. Periksa juga apakah TikTok Shop mengganti ID paketnya.
- [ ] Tinjauan Yoseo.

### WMS-035 — Daftar ambil dan daftar potong A4

Admin mencetak daftar barang yang diambil dari rak dan daftar barang yang perlu dipotong.

- [x] **Cetak daftar ambil** di Antrian Packing memuat pesanan yang siap dipacking: total per SKU tanpa rincian pesanan agar hemat kertas. Isi tiap pesanan dilihat di Antrian Packing atau lewat scan resi. Daftar dapat dibatasi ke pesanan yang harus dikirim hari ini atau terlambat, beserta pesanan lain di paket yang sama.
- [x] **Cetak daftar potong** di Produksi menggabungkan kebutuhan potong per SKU sesuai ADR-013. Barang yang sudah tertutup rak, finishing, jahitan, atau potongan tidak ikut.
- [x] Mencetak tidak mengubah stok, produksi, atau status pesanan. Seller dan Guest tidak menerima datanya.
- [x] Pada 23 Desember 2026, `supabase/tests/print-lists.sql` lulus di stack lokal. Hasil cetak ke PDF A4 lewat Chrome diperiksa dengan 37 pesanan contoh. Layar daftar ambil diperiksa di 768 × 1024 dan daftar potong di 360 × 800.
- [x] Migrasi `20261223270000_print_lists.sql` diterapkan di Development pada 23 Desember 2026.
- [ ] Cetak di printer A4 gudang.
- [x] Daftar ambil diperiksa di 1024 × 768.
- [ ] Tinjauan Yoseo.

### WMS-036 — Penandaan cetakan

Setiap daftar ambil dan daftar potong disimpan sebagai cetakan bernomor. Cetakan berikutnya hanya memuat isi yang belum dicetak.

- [x] Pesanan yang sudah masuk daftar ambil tidak dicetak lagi. Jika barang atau jumlahnya berubah, barangnya masuk daftar lagi dan kertas menyebut nomor pesanan serta cetakan lamanya.
- [x] Daftar potong hanya memuat kekurangan di luar jumlah yang sudah dicetak dan belum dicatat. **Catat potong** melunasi cetakan terlama lebih dulu.
- [x] Kertas memuat nomor cetakan, waktu cetak sampai menit, nama pencetak, dan kotak centang di tepi kiri. PDF yang dibuka lagi juga memuat waktu cetak ulang.
- [x] **Cetak dan tandai** menyimpan cetakan. Cara membukanya diatur di WMS-037.
- [x] Kertas memakai logo Satu atap dan warna mode terang. Penanda **Terlambat** terisi penuh dan **Hari ini** hanya bergaris agar tetap berbeda di printer hitam putih.
- [x] Antrian Packing dan Antrian potong menunjukkan yang sudah dicetak. Riwayat menampilkan 20 cetakan terakhir untuk dicetak ulang atau dibatalkan.
- [x] Pada 23 Desember 2026, `supabase/tests/print-sheets.sql` lulus di stack lokal. Alur cetak, pesanan baru, cetak ulang, dan pembatalan lulus di Chrome dengan akun Admin Gudang. Hasil PDF A4 diperiksa. Layar diperiksa di 360 × 800 dan 1024 × 768.
- [x] Migrasi `20261223280000_print_sheets.sql` diterapkan di Development pada 23 Desember 2026. Hak akses fungsi dan tabel sudah diperiksa.
- [x] Coba dengan pesanan sandbox.
- [ ] Tinjauan Yoseo.

### WMS-037 — PDF cetakan dan daftar centang

Cetakan dibuka sebagai PDF seperti label pengiriman, dan barangnya dapat dicentang di layar selama gudang belum memakai printer.

- [x] Di komputer, PDF A4 terbuka di tab baru sedangkan WMS menampilkan daftar centang. Di HP, tablet, dan aplikasi terpasang, daftar centang terbuka di halaman yang sama dan PDF disimpan sebagai berkas.
- [x] Centang tersimpan per cetakan dan SKU, terlihat di perangkat gudang lain, dan dikembalikan jika gagal disimpan. Cetakan yang dibatalkan tidak dapat dicentang.
- [x] Centang tidak mengubah stok atau produksi. Hasil potong tetap dicatat lewat **Catat potong**.
- [x] Pada 23 Desember 2026, `supabase/tests/print-sheet-checks.sql` lulus di stack lokal. PDF satu dan empat halaman diperiksa. Alurnya lulus di Chrome pada ukuran komputer dan simulasi HP 360 × 800.
- [x] Migrasi `20261223290000_print_sheet_checks.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [ ] Coba di HP, tablet, dan aplikasi terpasang.
- [ ] Tinjauan Yoseo.

### WMS-038 — Daftar jahit

Penjahit mendapat daftar potongan yang menunggu dijahit, urut dari pesanan yang harus didahulukan.

- [x] **Cetak daftar jahit** di tab **Antrian jahit** menampilkan satu baris per pesanan dan SKU. PDF, penandaan cetakan, riwayat, dan pembatalan mengikuti WMS-036 dan WMS-037.
- [x] Centang disimpan per pesanan dan SKU, karena SKU yang sama bisa ada di beberapa pesanan. Centang tidak mencatat produksi.
- [x] **Mulai jahit** melunasi cetakan terlama. Antrian jahit menandai baris yang sudah dicetak.
- [x] Pesanan yang didahulukan (ADR-028) kini naik di antrian jahit. Sebelumnya urutannya tetap memakai waktu pesanan asli.
- [x] Pada 23 Desember 2026, `supabase/tests/sewing-list.sql` dan seluruh tes lain lulus di stack lokal. Alurnya lulus di Chrome pada ukuran komputer dan simulasi HP 360 × 800.
- [x] Migrasi `20261223300000_sewing_list.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [ ] Coba di HP, tablet, dan aplikasi terpasang.
- [ ] Tinjauan Yoseo.

### WMS-039 — Tim produksi dan role PIC

Setiap barang tercatat dikerjakan oleh siapa, dan PIC bekerja dengan akunnya sendiri. Lihat [ADR-029](DECISIONS.md#adr-029--tim-produksi-dan-pic).

- [x] Menu **Tim** untuk Owner dan Super Admin: tambah, ubah nama, dan nonaktifkan penjahit serta tukang potong. Akun PIC ditampilkan di halaman yang sama.
- [x] Role **PIC Hanca** dan **PIC Finishing** dapat dipilih di Kelola Pengguna. Batasnya diperiksa di database, rute, dan menu.
- [x] Antrian potong meminta tukang potong, dan Antrian jahit meminta penjahit. Satu baris dapat dibagi ke beberapa penjahit lewat jumlahnya.
- [x] **Sedang dijahit** dikelompokkan per penjahit. **Finishing** memiliki **Lolos, masuk rak** dan **Perlu diperbaiki**.
- [x] Pada 23 Desember 2026, `supabase/tests/team.sql` dan seluruh tes lain lulus di stack lokal. Alur Owner, PIC Hanca, dan PIC Finishing lulus di Chrome pada ukuran komputer, dan tampilannya diperiksa di simulasi HP 360 × 800.
- [x] Migrasi `20261223310000_pic_roles.sql` dan `20261223310100_team.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [ ] Isi daftar tim yang sebenarnya dan tetapkan akun PIC.
- [ ] Tinjauan Yoseo.

### WMS-040 — Menu dan beranda PIC Hanca

PIC Hanca bekerja dari HP dengan lima menu di bar bawah: **BERANDA**, **POTONG**, **HANCA**, **JAHIT**, dan **SETOR**. Tablet memakai bar bawah yang sama. Desktop lebar memakai sidebar.

- [x] **POTONG** berisi antrian potong, **HANCA** antrian jahit, **JAHIT** barang yang dipegang tiap penjahit, dan **SETOR** penyerahan ke PIC Finishing beserta barang yang menunggu diperiksa.
- [x] Beranda menyapa PIC dengan nama akunnya dan menuliskan **Akun : PIC HANCA**. Super Admin mengisi nama akun lewat **Isi nama** di Kelola Pengguna. Gambar menu: keranjang untuk HANCA, mesin jahit untuk JAHIT, dan tangan untuk SETOR.
- [x] Beranda menampilkan **Target hari ini**, jumlah pekerjaan per tahap, barang yang dikembalikan PIC Finishing, dan beban tiap penjahit.
- [x] **Target hari ini** memuat barang pesanan yang belum selesai dijahit dengan batas kirim kurang dari 48 jam atau sudah lewat, diurutkan dari yang paling mendesak.
- [x] Tombol **Keluar** di HP ada di bawah Beranda karena bar bawah sudah penuh.
- [x] Pada 23 Desember 2026, `supabase/tests/hanca-home.sql` dan seluruh tes lain lulus di stack lokal. Alur PIC Hanca lulus di simulasi HP 360 × 800. Beranda juga diperiksa pada 768 × 1024 dan ukuran komputer.
- [x] Migrasi `20261223330000_user_names.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [x] Rifal menyetujui pemasangan isi beranda dan batas 48 jam pada 23 Desember 2026.
- [x] Migrasi `20261223320000_hanca_home.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [x] Waktu pembatalan otomatis TikTok Shop (`cancel_order_sla_time`) tampil di beranda PIC Hanca, beranda PIC Finishing, dan detail pesanan. Shopee hanya mengirim batas kirim menurut dokumentasi `v2.order.get_order_detail`, jadi waktunya tidak ditampilkan di sini. Perkiraan tanggalnya hanya ada di Dasbor (WMS-045). Urutan dan batas 48 jam di Target hari ini tetap memakai batas kirim.
- [x] Pada 24 Desember 2026, seluruh tes SQL dan tes fungsi dengan jawaban tiruan lulus. Tampilan diperiksa di 360 × 800 (Hanca), 768 × 1024 (Finishing), dan 1024 × 768 (detail pesanan).
- [x] Migrasi `20261224120000_order_cancel_by.sql` dan `marketplace-worker` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal.
- [x] Cocokkan waktu pembatalan otomatis dengan Seller Center memakai pesanan sandbox TikTok Shop. Definisi kolomnya baru dibaca dari salinan dokumentasi API.
- [x] Penanda **Pembeli minta batal** dikerjakan di WMS-043.
- [ ] Tinjauan Yoseo.

### WMS-041 — Menu dan beranda PIC Finishing

PIC Finishing memakai empat menu di bar bawah HP: **BERANDA**, **PERIKSA**, **DIPERBAIKI**, dan **RIWAYAT**. Tablet memakai bar bawah yang sama. Desktop lebar memakai sidebar.

- [x] **PERIKSA** berisi barang yang disetor PIC Hanca, dengan **Lolos, masuk rak** dan **Perlu diperbaiki**.
- [x] **DIPERBAIKI** menampilkan barang yang dikembalikan dan masih di penjahit, beserta alasannya. **RIWAYAT** menampilkan 50 pemeriksaan terakhir.
- [x] Beranda menampilkan sapaan, **Target hari ini**, jumlah pekerjaan, dan tiga pemeriksaan terakhir. Jumlah hari ini mengikuti tanggal WIB.
- [x] **Target hari ini** memuat barang pesanan yang menunggu diperiksa dengan batas kirim kurang dari 48 jam atau sudah lewat.
- [x] Pada 23 Desember 2026, `supabase/tests/finishing-home.sql` dan seluruh tes lain lulus di stack lokal. Alur PIC Finishing lulus di simulasi HP 360 × 800. Beranda juga diperiksa pada 768 × 1024 dan ukuran komputer.
- [x] Rifal menyetujui isi beranda pada 23 Desember 2026.
- [x] Migrasi `20261223340000_finishing_home.sql` terpasang di Development pada 23 Desember 2026. Hak aksesnya sudah diperiksa.
- [x] Rancangan layout baru (jalur jahitan, label sisa waktu, tombol jumlah) dicoba pada 23 Desember 2026. Rifal memilih tetap memakai tampilan sebelumnya.
- [x] Tampilan sebelumnya dipoles tanpa mengubah layout: ikon tahap, garis tepi sisa waktu, dan warna penekanan. Diperiksa pada 360 × 800, 768 × 1024, 1024 × 768, dan 1280 × 800.
- [x] Rifal menyetujui hasil polesan pada 23 Desember 2026.
- [ ] Tinjauan Yoseo.

### WMS-042 — Terima barang retur

Paket retur pembeli dan paket gagal kirim yang sampai kembali di gudang diperiksa per barang, lalu stoknya dicatat (dipilih Rifal, 23 Desember 2026). Lihat [ADR-030](DECISIONS.md#adr-030--terima-barang-retur) dan [panduan database](DATABASE.md#retur).

- [x] Sub tab **Retur** (`/wms/returns`) di menu WMS untuk Admin Gudang, Owner, dan Super Admin. Paket dibuka dari resi, nomor paket, atau nomor pesanan dengan alat scan, kamera, atau ketikan.
- [x] Setiap barang ditandai **Bagus**, **Perlu diperbaiki**, atau **Tidak layak jual**. Barang yang kembali sebagian bisa diterima bertahap, dan jumlahnya tidak bisa melebihi yang dikirim.
- [x] Barang retur yang perlu diperbaiki tampil di menu **PERIKSA** PIC Finishing beserta kerusakannya.
- [x] Penerimaan yang salah catat bisa dibatalkan selama barangnya belum dipakai. Riwayat ada di halaman Retur, detail pesanan, dan riwayat stok.
- [x] Pada 23 Desember 2026, `supabase/tests/order-returns.sql` dan seluruh tes lain lulus di stack lokal. Alurnya diuji di browser pada 360 × 800, dan form diperiksa juga pada 768 × 1024 dan 1280 × 800.
- [x] Data retur diambil dari API Shopee dan TikTok Shop setiap jam. Paket bisa dibuka dengan resi retur ([ADR-031](DECISIONS.md#adr-031--pantauan-paket-retur-dari-marketplace)).
- [x] Pantauan di halaman Retur: **Belum kembali**, **Di perjalanan**, **Belum dikirim pembeli**, **Sudah diterima**, dan **Ditutup**. Paket hilang, tercatat sampai tetapi tidak ada, terlalu lama, dan kurang isi masuk **Belum kembali**.
- [x] Pada 23 Desember 2026, pantauan lulus `supabase/tests/marketplace-returns.sql`, tes Deno dengan jawaban API tiruan, dan uji browser lokal pada 360 × 800, 768 × 1024, 1024 × 768, dan 1280 × 800.
- [x] Migrasi `20261223350000` sampai `20261223350200` dan `marketplace-worker` terpasang di Development pada 23 Desember 2026. Worker membaca data retur toko sandbox TikTok tanpa galat. Tokonya belum punya retur.
- [ ] Pastikan scope `seller.return_refund.basic` juga aktif pada aplikasi TikTok untuk Production sebelum rilis. Toko sandbox di Development sudah menerima permintaannya.
- [ ] Nyalakan pengambilan data Shopee setelah peringatan keamanan dari Shopee jelas.
- [ ] Konfirmasi batas 14 hari, 1 hari setelah tercatat sampai, dan 2 hari sebelum batas tanggapan.
- [ ] Cocokkan hasilnya dengan retur sungguhan di sandbox kedua marketplace.
- [ ] Coba dengan pesanan sandbox yang sudah dikirim, lalu dengan alat scan di tablet gudang.
- [x] Seller memantau retur tokonya di menu **Retur** (`/seller/returns`): posisi paket, masalah, hasil pemeriksaan gudang, dan kasus yang ditutup beserta catatannya. Seller hanya membaca, dan nama petugas gudang tidak dikirim.
- [x] Pada 24 Desember 2026, `supabase/tests/seller-returns.sql` dan seluruh tes SQL lain lulus di stack lokal. Portal seller diperiksa di browser pada 360 × 800, 768 × 1024, dan 1024 × 768. Pantauan dan tutup kasus di halaman Retur gudang diuji ulang pada 1024 × 768.
- [x] Migrasi `20261224090000_seller_returns.sql` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal.
- [ ] Coba dengan akun Seller sandbox.
- [ ] Tinjauan Yoseo untuk skema, ADR-030, dan ADR-031.

### WMS-043 — Penanda pembeli minta batal

Pesanan TikTok Shop yang diminta batal oleh pembeli ditandai sebelum seller memutuskan, supaya pesanan salah klik tidak telanjur dijahit atau dipacking (diminta Rifal, 24 Desember 2026).

- [x] Penanda **Pembeli minta batal** tampil di Daftar Pesanan, detail pesanan, Antrian Packing, panel scan, dan Target hari ini PIC Hanca dan PIC Finishing. Dasbor menampilkan jumlahnya bila ada dan membuka daftar yang sudah disaring.
- [x] Setiap pesanan ditandai sendiri-sendiri. Pasangannya dalam paket gabungan tidak ikut ditandai.
- [x] Penanda hanya memperingatkan. Packing, stok, dan produksi tidak diblokir, dan pesanan baru dianggap batal setelah status marketplace-nya batal.
- [x] Penanda hilang setelah sinkronisasi berikutnya bila permintaan ditarik atau ditolak.
- [x] Webhook TikTok Shop tipe 11 hanya menjadi sinyal untuk mengambil ulang pesanan. Status tidak dibaca dari isi webhook.
- [x] Pada 24 Desember 2026, seluruh tes SQL (termasuk `supabase/tests/order-cancel-request.sql`), tes Edge Function, dan tes integrasi marketplace lulus di stack lokal. Tampilan Dasbor, Daftar Pesanan, serta beranda PIC Hanca dan PIC Finishing diperiksa di browser pada 360 × 800, 768 × 1024, dan 1024 × 768. Detail pesanan dan kartu Antrian Packing diperiksa pada 360 × 800 dan 768 × 1024, panel scan pada 360 × 800 dan 1024 × 768. Setiap layar dilihat dalam mode terang dan gelap, tidak di semua ukuran, kecuali kartu Antrian Packing yang baru dilihat dalam mode terang.
- [x] Migrasi `20261224130000_order_cancel_requests.sql`, `marketplace-worker`, dan `tiktok-webhook` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal. Webhook tanpa tanda tangan ditolak dengan 401.
- [ ] Aktifkan topik **Cancellation status change** di Partner Center untuk aplikasi Development, lalu minta batal satu pesanan sandbox, termasuk satu pesanan dalam paket gabungan. Nomor tipe 11 dan isi kirimannya baru dibaca dari rujukan pihak ketiga.
- [ ] Tinjauan Yoseo untuk skema dan webhook.

### WMS-044 — Pesanan manual

Seller mencatat pesanan di luar Shopee dan TikTok Shop, lalu gudang mengerjakannya bersama pesanan lain (ditetapkan Rifal, 24 Desember 2026). Lihat [ADR-032](DECISIONS.md#adr-032--pesanan-manual). HPP, Escrow, dan Profit tidak termasuk.

- [x] Seller membuat pesanan dari tombol **Pesanan manual** di portalnya: produk dan jumlah, batas kirim opsional, dan catatan opsional. Seller tanpa toko marketplace juga bisa. Admin Gudang, Owner, dan Super Admin membuatnya dari Daftar Pesanan. Role lain ditolak di database.
- [x] Barang yang siap masuk Antrian Packing, dan yang kurang masuk antrian potong. SKU paket dihitung per komponen.
- [x] Setelah barang siap, pesanan tampil di **Pilih penyerahan** dan seller menerima notifikasi satu kali.
- [x] Seller memilih **Ambil di gudang** atau **Kirim dari gudang**. Untuk kirim, nama, nomor telepon, alamat penerima, dan metode pembayaran (DFOD atau Transfer) wajib diisi, juga di database.
- [x] Pesanan yang belum dipilih penyerahannya tidak bisa dipacking dan tidak masuk daftar ambil. Data penerima tampil di Antrian Packing, panel scan, dan detail pesanan.
- [x] Pesanan seller lain tidak bisa dilihat, diubah, atau dibatalkan.
- [x] Pesanan bisa dibatalkan seller atau gudang dengan alasan selama belum dipacking. Setelah dipacking, gudang menandainya sudah diserahkan.
- [x] Pesanan berlabel **Manual**, bisa disaring dari pilihan platform, dan tampil di grafik Dasbor bila ada. Sumbernya tidak tampil di Toko Marketplace, katalog, sinkronisasi, dan pemasangan akun seller.
- [x] Kiriman ulang karena koneksi putus tidak membuat pesanan ganda.
- [x] Pada 24 Desember 2026, seluruh tes SQL, tes Edge Function, dan tes integrasi marketplace lulus di stack lokal. Alur buat, pilih penyerahan, packing, serahkan, dan batal dicoba di browser. Portal seller diperiksa pada 360 × 800, 768 × 1024, dan 1024 × 768, Antrian Packing pada 768 × 1024, dan detail pesanan gudang pada 1024 × 768.
- [x] `marketplace-worker`, lalu migrasi `20261224140000_manual_platform.sql` dan `20261224150000_manual_orders.sql`, terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal. Cron worker tetap menjawab 200. Pakai urutan yang sama saat rilis Production, karena worker lama tidak mengenal notifikasi barang siap, lalu pasang frontend.
- [ ] Coba di Development dengan akun Seller dan Admin Gudang, termasuk notifikasi perangkat.
- [ ] Konfirmasi Rifal atas rincian penerapan di ADR-032.
- [ ] Tinjauan Yoseo untuk skema dan ADR-032.

### WMS-045 — Pesanan batal otomatis di Dasbor

Dasbor menampilkan pesanan yang dibatalkan marketplace hari ini atau besok jika tidak dikirim (diminta Rifal, 24 Desember 2026). Aturan tanggalnya ada di [ADR-033](DECISIONS.md#adr-033--tanggal-batal-otomatis).

- [x] Jumlah **Terancam batal hari ini** dan **Terancam batal besok** tampil paling atas di Dasbor dan membuka Daftar Pesanan yang sudah disaring.
- [x] Tulisannya memakai "Terancam batal" dan menyebut pesanannya belum batal, supaya karyawan tidak mengira pesanan sudah dibatalkan (masukan Rifal).
- [x] Lima pesanan paling mendesak tampil beserta toko dan tahapnya. Pesanan TikTok Shop menampilkan sisa waktu, dan pesanan Shopee ditandai sebagai perkiraan.
- [x] Pesanan yang sudah dikirim atau batal tidak dihitung. Seller tidak menerima datanya.
- [x] Pada 24 Desember 2026, `supabase/tests/auto-cancel.sql` dan seluruh tes SQL lain lulus di stack lokal. Dasbor diperiksa di browser pada 360 × 800 dan 768 × 1024 (gelap) serta 1024 × 768 (terang), termasuk saat kosong. Daftar yang terbuka diperiksa pada 1024 × 768.
- [x] Migrasi `20261224160000_auto_cancel_alert.sql` terpasang di Development pada 24 Desember 2026. Skema dan hak aksesnya sama dengan stack lokal.
- [x] Cocokkan tanggal Shopee dan waktu TikTok Shop dengan Seller Center, termasuk pesanan yang batas kirimnya berdekatan dengan hari Minggu atau libur.
- [ ] Tinjauan Yoseo.

### WMS-046 — Produk Master dan Daftar Pesanan

**Selesai** pada 29 Desember 2026.

- [x] Daftar Pesanan, pencarian, jumlah per tab, dan detail hanya menampilkan SKU master yang diproses gudang. Pesanan campuran menampilkan baris yang memenuhi syarat.
- [x] Owner dan Super Admin dapat mengubah SKU dan menghapus master yang bebas dari relasi operasional. SKU sumber marketplace tetap tersimpan.
- [x] Produk Marketplace menampilkan status master per varian dan jumlah varian terdaftar untuk produk yang baru terdaftar sebagian.
- [x] Lint, build, 45 skrip SQL lokal dengan PGlite dan pengujian browser dengan data simulasi pada 768 × 1024 dan 1024 × 768 lulus. Tes regresi ada di `supabase/tests/master-product-management.sql`.
- [x] Pencocokan SKU master mengabaikan kapitalisasi di pesanan, Dasbor, katalog, paket, dan stok. Tes lokal memverifikasi SKU duplikat ditolak dan SKU asli marketplace tetap tersimpan.
- [x] WMS-046. Konversi maksimal 50 produk katalog per toko melalui pilihan checkbox. Tes SQL memeriksa SKU kosong, duplikat lintas produk, master lama, dan konversi ulang.
- [x] WMS-046. Ubah kategori hingga 50 SKU master sekaligus ke Diproses gudang atau Barang seller. Tes SQL memeriksa kedua arah dan pembatalan batch jika ada stok.
- [x] Ringkasan halaman dan jumlah hasil di Produk Marketplace, Produk Master, dan Daftar Pesanan. Uji browser 768 x 1024 dan 1024 x 768 lulus dengan data simulasi.
- [x] WMS-004 dan WMS-024. Notifikasi masuk dan ringkasan produksi mengikuti SKU gudang. Tes lokal mencakup pesanan campuran, riwayat lama, push, dan saldo SKU nonaktif.
- [x] WMS-046. Hapus hingga 50 SKU master dengan konfirmasi. Tes SQL dan browser dengan data simulasi lulus pada 768 x 1024 dan 1024 x 768.
- [x] WMS-014. Filter status dan jumlah produk per toko Shopee dan TikTok Shop. Tes SQL dan browser dengan data simulasi pada 768 x 1024 dan 1024 x 768 lulus.
- [x] WMS-030. Portal seller membedakan Barang seller, Produk gudang, dan Nonaktif. Tes SQL dan browser dengan data simulasi lulus pada 768 x 1024 dan 1024 x 768.

- [x] WMS-003. Impor Excel BOM dengan pratinjau, validasi server dan perlindungan BOM lama. Uji lokal 485 paket dan browser 768 x 1024 serta 1024 x 768 lulus.

- [x] WMS-003. Badge BOM Paket di Produk Master dan katalog marketplace per produk dan varian. Uji browser 768 x 1024 dan 1024 x 768 lulus dengan data simulasi.

- [x] WMS-046. Impor Excel Produk Master dengan pratinjau, kategori dan perlindungan SKU duplikat. Uji lokal 78 komponen dan 143 BOM susulan lulus.

### WMS-047 — Potong manual, batalkan tahap, dan SKU

Status: **Dalam pengerjaan**

Permintaan Rifal, 30 Desember 2026. Lihat [ADR-034](DECISIONS.md#adr-034--potong-manual-pembatalan-tahap-dan-penamaan-sku).

- [x] Tambah antrian potong manual untuk stok per SKU.
- [x] Batalkan catatan potong, serahkan, setor, lolos, dan perbaikan.
- [x] Tambah Hanca Manual di Antrian jahit untuk potongan yang terlewat dicatat, beserta pembatalannya. Diuji di browser sebagai Super Admin dan PIC Hanca pada 768 × 1024; tampilan formulir juga diperiksa pada 360 × 800.
- [x] Hasil potong tanpa pilihan tukang potong.
- [x] Daftar produksi, menu WMS, dan cetakan memakai SKU.
- [x] Pada 30 Desember 2026, 46 skrip SQL lokal, typecheck, lint, dan build lulus. Dengan data contoh dan akun PIC Hanca, PIC Finishing, serta Admin Gudang, semua tahap beserta pembatalannya, beranda PIC, Stok Gudang, dan Retur diperiksa di browser pada 768 × 1024. Antrian Packing diperiksa pada 1024 × 768 dan Antrian potong pada 360 × 800. Isi PDF daftar potong, ambil, dan jahit diperiksa.
- [x] Migrasi `20261230090000_production_manual_cut_and_undo.sql` dan `20261230100000_manual_handover.sql` diterapkan di Development pada 30 Desember 2026. Production belum.
- [ ] Tinjauan Yoseo.
