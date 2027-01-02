# Log keputusan

Gunakan **Ditetapkan** untuk arahan yang sudah diberikan, **Usulan** untuk pilihan yang masih perlu persetujuan, **Terbuka** untuk pertanyaan tanpa pilihan final, dan **Diganti** untuk keputusan yang punya penerus. Status Ditetapkan mencatat arahan proyek. Status implementasi diverifikasi di repository dan lingkungan terkait.

| ID      | Status     | Keputusan atau pertanyaan                                                                                                                                                                                                                                                                       | Alasan dan dampak                                                                                                                                                                                             |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-001 | Ditetapkan | `AGENTS.md` menjadi panduan bersama. `CLAUDE.md` mengimpor `@AGENTS.md`.                                                                                                                                                                                                                        | Kedua developer memulai dari panduan yang sama. Perubahan lintas fitur ditinjau bersama. [Sintaks impor Claude Code](https://code.claude.com/docs/en/memory#import-additional-files)                          |
| ADR-002 | Ditetapkan | UI tablet-first di portrait dan landscape, dokumentasi serta UI dalam bahasa Indonesia, identifier internal dalam bahasa Inggris.                                                                                                                                                               | Admin gudang memakai tablet. Kedua orientasi masuk verifikasi perubahan UI.                                                                                                                                   |
| ADR-003 | Ditetapkan | Gaya minimalis dengan navy dan krem, token semantik, dan komponen bersama.                                                                                                                                                                                                                      | Aksi dan status konsisten, dengan warna yang dapat dikelola terpusat.                                                                                                                                         |
| ADR-004 | Ditetapkan | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, pnpm, PWA, Cloudflare Pages, serta Supabase Cloud dengan Auth, PostgreSQL, Edge Functions, dan Cron. Docker opsional lokal.                                                                                                                   | Batas frontend dan backend terdokumentasi. Implementasi deployment mengikuti [arsitektur](ARCHITECTURE.md).                                                                                                   |
| ADR-005 | Usulan     | Nilai hex, Inter, dan matriks viewport awal di [sistem desain](DESIGN_SYSTEM.md).                                                                                                                                                                                                               | Tim dapat memulai dari baseline yang sama, lalu memvalidasi di tablet admin.                                                                                                                                  |
| ADR-006 | Usulan     | PWA dengan cache aset statis dan koneksi aktif untuk menyimpan perubahan operasional.                                                                                                                                                                                                           | Sinkronisasi perubahan secara offline perlu rancangan konflik, akses, dan pemulihan tersendiri jika kelak dibutuhkan.                                                                                         |
| ADR-007 | Terbuka    | Alokasi stok, batch, pemetaan status marketplace, sumber data stok, dan tindak lanjut produksi.                                                                                                                                                                                                 | Ikuti pertanyaan dan contoh di [aturan bisnis](BUSINESS_RULES.md). Pemilik proses mengonfirmasi sebelum hasil dipakai dalam operasional.                                                                      |
| ADR-008 | Ditetapkan | SKU seller konsisten untuk varian fisik yang sama di semua toko Shopee dan TikTok Shop.                                                                                                                                                                                                         | SKU dapat menjadi identitas barang lintas toko. Baris tanpa SKU tetap tampil di pesanan dan tidak digabung berdasarkan nama produk.                                                                           |
| ADR-009 | Ditetapkan | Owner mengelola Produk Master dan mengaktifkan SKU untuk diproses gudang.                                                                                                                                                                                                                       | Filter diterapkan per baris pesanan. Produk yang belum terdaftar atau nonaktif tetap bisa diperiksa pada tampilan Semua pesanan.                                                                              |
| ADR-010 | Ditetapkan | Hosting frontend memakai Cloudflare Workers Static Assets dengan integrasi GitHub karena dashboard akun membuka alur Workers Builds.                                                                                                                                                            | Menggantikan bagian hosting Cloudflare Pages di ADR-004. Supabase tetap menangani autentikasi, database, dan integrasi backend.                                                                               |
| ADR-011 | Ditetapkan | Stok tersedia = stok rak + stok finishing − stok yang sudah dicadangkan pesanan. Pesanan mencadangkan stok begitu dibayar, dengan prinsip siapa cepat dia dapat lintas toko. Stok fisik rak baru berkurang saat paket dipacking. Lihat [ADR-011](#adr-011--stok-tersedia-dan-cadangan-pesanan). | Seller melihat angka yang masih bisa dijual. Opname tetap menghitung barang fisik di rak. Stok finishing bernilai 0 sampai alur produksi (Fase 4) tersedia. Menutup BR-06 dan bagian alokasi stok di ADR-007. |
| ADR-012 | Ditetapkan | Seller adalah akun WMS yang memiliki satu atau lebih toko marketplace terhubung. Seller hanya melihat pesanan dari tokonya sendiri dan stok tersedia gudang. Lihat [ADR-012](#adr-012--akun-seller-pemilik-toko).                                                                               | Menambah role `seller` dan relasi kepemilikan toko. Seller tidak bisa mencatat stok atau melihat toko lain.                                                                                                   |
| ADR-013 | Ditetapkan | Seller memasang semua produk sebagai tersedia di tokonya. Pesanan yang tidak tertutup stok rak atau finishing otomatis masuk antrian produksi: potong (digabung per SKU), jahit (per pesanan sesuai prioritas), finishing, lalu rak. Lihat [ADR-013](#adr-013--antrian-produksi-otomatis).      | Kekurangan stok tidak membatasi penjualan, tetapi menjadi pekerjaan produksi. Stok finishing dari ADR-011 kini terisi. Menutup BR-05 untuk tahap awal.                                                        |
| ADR-014 | Ditetapkan | Daftar Pesanan dikelompokkan dari status asli Shopee dan TikTok Shop: Belum dibayar, Siap dikirim, Sudah dipacking, Dikirim, Selesai, Dibatalkan, Gagal kirim, Pengembalian, dan Lainnya. Lihat [ADR-014](#adr-014--kelompok-status-daftar-pesanan).                                            | Mengubah WMS-016 karena pesanan Belum dibayar ikut tampil. Menjawab sebagian BR-03.                                                                                                                           |
| ADR-034 | Ditetapkan | Antrian potong dapat ditambah manual untuk stok, catatan tiap tahap produksi dapat dibatalkan, hasil potong tidak lagi dicatat per tukang potong, dan barang di menu WMS disebut dengan SKU. Lihat [ADR-034](#adr-034--potong-manual-pembatalan-tahap-dan-penamaan-sku).                        | Mengubah ADR-013 dan ADR-029.                                                                                                                                                                                 |

### ADR-011 — Stok tersedia dan cadangan pesanan

- Tanggal: 2026-12-21.
- Status: Ditetapkan oleh Rifal. Yoseo meninjau keputusan ini saat review branch `development`.
- Konteks: seller tidak bisa melihat stok gudang yang sebenarnya. Opsi yang dipertimbangkan untuk angka seller: hanya rak, rak dikurangi antrian, atau rak ditambah finishing dikurangi antrian. Opsi waktu pengurangan stok: saat dibayar atau saat dipacking. Opsi pembagian: siapa cepat dia dapat atau jatah per seller.
- Keputusan:
  - **Stok tersedia** = stok rak + stok finishing − stok yang dicadangkan.
  - Stok **berkurang saat pesanan dibayar**, dalam bentuk cadangan. Cadangan dihitung dari baris pesanan dengan SKU Produk Master yang diproses gudang, pada pesanan yang sudah dibayar, belum dikirim, belum dibatalkan, dan belum dipacking di WMS.
  - Pembagian memakai prinsip **siapa cepat dia dapat**. Pesanan yang lebih dulu dibuat dipenuhi lebih dulu, dari toko mana pun.
  - Stok fisik rak berkurang ketika admin menandai paket **sudah dipacking**. Pada saat itu cadangan pesanan juga lepas. Membatalkan packing mengembalikan barang ke rak dan membuat cadangan aktif lagi selama status pesanan masih menunggu dikirim.
- Status marketplace yang dianggap sudah dibayar dan menunggu dikirim untuk sementara: Shopee `READY_TO_SHIP`, `PROCESSED`, `RETRY_SHIP`, dan TikTok Shop `AWAITING_SHIPMENT`, `PARTIALLY_SHIPPING`, `AWAITING_COLLECTION`. Daftar ini disimpan di satu fungsi database dan perlu diselaraskan dengan WMS-017 dan BR-03.
- Dampak: tabel stok menyimpan saldo fisik rak. Stok tersedia dihitung saat dibaca. Angka tersedia bisa negatif bila pesanan melebihi stok. Dalam keadaan itu, pesanan yang lebih baru ditandai kurang stok.
- Contoh: rak berisi 5 pcs SKU A dan finishing 3 pcs. Pesanan X (pukul 09.00) dan Y (pukul 10.00) masing-masing memesan 4 pcs dan sudah dibayar. Stok tersedia = 5 + 3 − 8 = 0. Pesanan X tercukupi dari rak. Pesanan Y kekurangan 3 pcs dari rak dan menunggu barang finishing masuk rak. Setelah X dipacking, rak menjadi 1, cadangan 4, dan stok tersedia tetap 0.

### ADR-012 — Akun seller pemilik toko

- Tanggal: 2026-12-21.
- Status: Ditetapkan oleh Rifal.
- Keputusan: satu akun seller dapat memiliki satu atau lebih toko marketplace yang sudah terhubung. Super Admin menetapkan role Seller dan toko miliknya.
- Dampak: seller membuka portal berisi stok tersedia per SKU dan pesanan tokonya, lengkap dengan status packing (**Menunggu packing** atau **Sudah dipacking**). Pesanan yang tidak berisi satu pun SKU gudang tampil sebagai **Tidak diproses gudang** dan tidak dihitung sebagai menunggu packing (diputuskan Rifal, 21 Desember 2026). Seller tidak melihat HPP, riwayat mutasi, pembeli toko lain, atau menu admin.

### ADR-013 — Antrian produksi otomatis

- Tanggal: 2026-12-21.
- Status: Ditetapkan oleh Rifal.
- Konteks: alur gudang Ciakar berbeda dengan wms-falka lama. Seller tidak menunggu stok gudang dan memasang semua produk sebagai tersedia.
- Keputusan:
  - Setiap baris pesanan yang sudah dibayar dan belum dipacking dipenuhi berurutan dari pesanan terlama, berturut-turut dari stok **rak**, **finishing**, **sedang dijahit**, lalu **sudah dipotong**. Sisa yang belum tertutup menjadi kebutuhan **antrian potong**.
  - **Antrian potong** digabung per SKU (batch) agar tukang potong memotong sekaligus.
  - **Antrian jahit** disusun per pesanan sesuai prioritas pesanan terlama, dan diisi dari potongan yang menunggu dijahit.
  - WMS mencatat tahap dan jumlah saja: dipotong, mulai dijahit, setor ke finishing, dan selesai finishing masuk rak. Penjahit dan tukang potong dicatat sejak [ADR-029](#adr-029--tim-produksi-dan-pic). Upah dan bahan belum dicatat.
  - Pesanan batal sebelum dipotong otomatis hilang dari antrian potong. Potongan milik pesanan batal yang belum dijahit hilang dari antrian jahit dan dialihkan ke pesanan lain dengan SKU yang sama. Potongan tanpa pesanan ditampilkan terpisah.
- Dampak: antrian dihitung ulang setiap kali dibaca dari pesanan, stok rak, dan saldo tiap tahap produksi, sehingga pembatalan tidak perlu diproses manual. Seller melihat tahap pesanannya: **Antrian potong**, **Menunggu dijahit**, **Dijahit**, **Finishing**, **Siap dipacking**, atau **Sudah dipacking**.
- Contoh: rak 1, finishing 0, dijahit 2, dipotong 0 untuk SKU A. Pesanan X (2 pcs, terlama), Y (2 pcs), dan Z (3 pcs). X: 1 dari rak dan 1 dari dijahit. Y: 1 dari dijahit dan 1 antrian potong. Z: 3 antrian potong. Antrian potong SKU A = 4 pcs. Jika Y batal, 1 pcs yang sedang dijahit untuk Y beralih ke Z, dan antrian potong menjadi 2 pcs.

### ADR-014 — Kelompok status Daftar Pesanan

- Tanggal: 2026-12-21.
- Status: Ditetapkan oleh Rifal. Perlu ditinjau Yoseo karena menyentuh WMS-016 dan WMS-017.
- Keputusan: status disimpan apa adanya dari API marketplace dan dikelompokkan oleh `wms_private.order_status_group`.

| Kelompok                        | Shopee                                                                  | TikTok Shop                                                  |
| ------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| Belum dibayar                   | UNPAID                                                                  | UNPAID, ON_HOLD                                              |
| Perlu Dikirim · Perlu Diproses  | READY_TO_SHIP atau IN_CANCEL yang belum dipacking                       | AWAITING_SHIPMENT yang belum dipacking                       |
| Perlu Dikirim · Telah Diproses  | PROCESSED yang belum dipacking (pengiriman sudah diatur dan punya resi) | AWAITING_COLLECTION, PARTIALLY_SHIPPING yang belum dipacking |
| Perlu Dikirim · Sudah Dipacking | Status Perlu Dikirim yang sudah dipacking di WMS                        | Status Perlu Dikirim yang sudah dipacking di WMS             |
| Dikirim                         | SHIPPED, TO_CONFIRM_RECEIVE                                             | IN_TRANSIT                                                   |
| Selesai                         | COMPLETED                                                               | DELIVERED, COMPLETED                                         |
| Dibatalkan                      | CANCELLED                                                               | CANCELLED                                                    |
| Gagal kirim                     | RETRY_SHIP                                                              | Belum ada status order                                       |
| Pengembalian                    | TO_RETURN                                                               | Belum ada status order                                       |
| Lainnya                         | Status yang belum dikenal                                               | Status yang belum dikenal                                    |

- Perubahan 28 Desember 2026. Shopee `IN_CANCEL` dan permintaan pembeli TikTok Shop ditandai **Pembatalan diajukan** sampai diputuskan. Shopee tetap di Perlu Dikirim dengan cadangan stok aktif jika belum dipacking. Pengaturan pengiriman menunggu keputusan Shopee. Hanya `CANCELLED` memicu notifikasi batal.
- Tab Perlu Dikirim dibagi Perlu Diproses, Telah Diproses, dan Sudah Dipacking (diputuskan Rifal, 21 Desember 2026). Resi tidak dibaca langsung. Status marketplace di atas baru muncul setelah pengiriman diatur. Pesanan yang dipacking sebelum pengiriman diatur juga masuk Sudah Dipacking.
- Dampak: pesanan Belum dibayar tampil di Daftar Pesanan, berbeda dengan rencana WMS-016. Status asli tetap ditampilkan untuk penelusuran.
- Tambahan 24 Desember 2026 (disetujui Rifal, menunggu tinjauan Yoseo): pesanan Dikirim, Selesai, Dibatalkan, atau Lainnya berpindah kelompok menurut data retur (ADR-031) dan penerimaan di gudang (ADR-030).
  - **Gagal kirim** jika retur diajukan atau paket ditolak saat masih dibawa kurir, atau gudang menerimanya sebagai Gagal kirim.
  - **Pengembalian** untuk retur lain, termasuk refund tanpa barang, atau jika gudang menerimanya sebagai Retur pembeli.
  - Pengajuan yang ditolak atau dibatalkan dan penerimaan yang dibatalkan tidak dihitung.
  - Kelompok ini hanya untuk tampilan. Pesanan Belum dibayar dan Perlu Dikirim tidak pernah berpindah, dan packing, produksi, serta koreksi tetap memakai status pesanan.
  - TikTok Shop tidak menyediakan penanda gagal kirim, sehingga pesanannya tetap di Dibatalkan sampai gudang menerima paketnya.

### ADR-015 — Isi paket dan kebutuhan komponen

- Tanggal: 2026-12-22.
- Status: Ditetapkan oleh Rifal. Menutup pertanyaan BOM di WMS-003 dan menggantikan checklist manual WMS-007.
- Keputusan:
  - Owner dan Super Admin mengisi komponen SKU paket di Produk Master, masing-masing 1 sampai 100 pcs per paket dan maksimal 20 komponen. Komponen tidak boleh berupa paket lain.
  - Pesanan paket dipecah menjadi kebutuhan per komponen. Stok rak, cadangan, packing, potong, jahit, dan finishing dihitung per komponen. SKU paket tidak menerima stok masuk atau catatan potong.
  - Komponen otomatis ditandai **Diproses gudang** dan tidak bisa dinonaktifkan selama masih dipakai paket.
  - Stok tersedia paket untuk seller adalah jumlah paket lengkap yang bisa disusun dari komponen tersedia.
- Contoh: setelan berisi Jas ×1 dan Celana ×1. Pesanan 2 setelan dan 1 celana membutuhkan Jas 2 dan Celana 3. Dengan rak Jas 5 dan Celana 2, Celana kurang 1 dan masuk antrian potong.
- Dampak: mengubah isi paket langsung mengubah kebutuhan pesanan yang belum dipacking.

### ADR-016 — Koreksi produk pesanan

- Tanggal: 2026-12-22.
- Status: Ditetapkan oleh Rifal. Sejak ADR-027, Admin Gudang juga dapat mengoreksi.
- Keputusan: Owner dan Super Admin dapat mengganti SKU dan jumlah satu baris pesanan. Alasan wajib diisi. Koreksi hanya berlaku di WMS dan tidak dikirim ke marketplace.
- Data asli tetap di `orders.items`. Perhitungan gudang memakai `orders.work_items`, yang disusun ulang dari data asli dan koreksi terakhir setiap kali pesanan disinkronkan.
- Koreksi ditolak setelah pesanan dipacking, dikirim, selesai, atau batal. Koreksi dapat dikembalikan ke data asli. Semua perubahan tercatat beserta pengoreksi, waktu, dan alasan.

### ADR-017 — Cetak label pengiriman

- Tanggal: 2026-12-22.
- Status: Ditetapkan oleh Rifal.
- Catatan: bagian pengaturan pengiriman diganti oleh ADR-020, dan konfirmasi setelah mencetak diganti oleh ADR-021.
- Keputusan: WMS hanya mengambil dan membuka dokumen label. Pengaturan pengiriman tetap dilakukan di Seller Center, jadi tidak ada aksi tulis pengiriman ke toko live dari WMS. Pada Shopee, WMS meminta pembuatan dokumen label sebelum mengunduhnya.
- Label tersedia untuk status PROCESSED (Shopee) serta AWAITING_COLLECTION dan PARTIALLY_SHIPPING (TikTok Shop). Status **Sudah dicetak** disimpan per paket setelah operator mengonfirmasi, dan label dapat dicetak ulang.
- Satu paket dapat berisi beberapa pesanan dari toko yang sama. Status cetak berlaku untuk semua pesanan di paket itu, dan setiap pesanan menampilkan pesanan lain yang digabung.

### ADR-018 — Notifikasi pesanan

- Tanggal: 2026-12-22.
- Status: Notifikasi saat aplikasi ditutup ditetapkan oleh Rifal. Penerima, termasuk seller, ditetapkan oleh Rifal pada 2026-12-23.
- Keputusan: **Pesanan masuk** dikirim sekali ketika pesanan pertama kali berada di Perlu Dikirim, dan **Pesanan dibatalkan** sekali ketika pesanan yang pernah masuk Perlu Dikirim beralih ke Dibatalkan. Notifikasi tampil di lonceng, toast, dan Web Push pada perangkat yang mengaktifkannya.
- Penerima: Admin Gudang, Owner, dan Super Admin menerima notifikasi semua toko. Seller hanya menerima notifikasi toko yang terhubung ke akunnya, dan riwayat sebelum toko dihubungkan tidak dihitung belum dibaca.
- Notifikasi seller membuka **Semua pesanan** di portal seller. Lonceng seller diperbarui setiap 30 detik karena siaran realtime mengikuti RLS gudang.
- Pesanan yang sudah ada saat migrasi tidak memicu push. Lebih dari tiga peristiwa sejenis diringkas menjadi satu push. Peristiwa yang lebih lama dari satu jam tidak dikirim sebagai push.
- Dampak: isi push memuat nomor pesanan dan nama toko, terenkripsi, dan dikirim lewat layanan push milik penyedia browser. Nama dan catatan pembeli tidak disertakan.

### ADR-019 — Tampilan gaya seller center

- Tanggal: 2026-12-22.
- Status: Usulan. Menunggu tinjauan Rifal dan Yoseo. Jika disetujui, bagian warna krem di ADR-003 serta nilai hex dan huruf Inter di ADR-005 diganti.
- Arahan: Rifal meminta tampilan bergaya seller center dan gudang yang simpel, nyaman dilihat, dan warnanya serasi.
- Usulan: latar abu-abu beton, panel putih, navy untuk aksi utama, garis `tape` untuk pekerjaan yang menunggu, dan huruf Barlow. Sidebar mengikuti warna panel.
- Daftar Pesanan memakai baris kepala per pesanan di semua ukuran layar. Tahap Perlu Diproses, Telah Diproses, dan Sudah Dipacking tampil sebagai jalur kerja. Status asli marketplace tetap tersedia di detail pesanan.

### ADR-020 — Atur pengiriman dari WMS

- Tanggal: 2026-12-22.
- Status: Fitur diminta oleh Rifal. Izin per toko dan perlindungan di bawah ini diusulkan dan menunggu tinjauan Yoseo. Entri ini mengganti bagian ADR-017 yang menyatakan pengiriman hanya diatur di Seller Center.
- Keputusan: Admin Gudang, Owner, dan Super Admin dapat mengatur pengiriman satu atau beberapa pesanan dari WMS. Operator meninjau pilihan setiap paket sebelum mengirim perintah.
- Usulan pengaman: setiap toko tidak diizinkan secara bawaan. Owner atau Super Admin mengizinkannya per toko di **Toko Marketplace**, dan setiap perubahan izin tercatat. Backend menolak permintaan untuk toko yang belum diizinkan. Izin toko live hanya diaktifkan setelah pemilik proyek menyetujuinya.
- Shopee: operator memilih jadwal penjemputan atau antar ke counter dari pilihan yang diberikan Shopee. Kurir yang meminta data tambahan, seperti cabang atau nomor resi, tetap diatur di Seller Center.
- TikTok Shop: cara serah barang mengikuti pengaturan gudang di Seller Center, jadi WMS tidak menampilkan pilihan.
- Permintaan yang tidak dijawab marketplace dianggap belum pasti dan tidak dapat diulang selama 10 menit. Penolakan yang jelas boleh langsung dicoba lagi.
- Contoh: dua pesanan TikTok Shop dalam satu paket gabungan dipilih bersama. WMS mengirim satu perintah yang berlaku untuk keduanya.

### ADR-021 — Cetak label massal dan status cetak otomatis

- Tanggal: 2026-12-23.
- Status: Diminta oleh Rifal. Menunggu tinjauan Yoseo. Entri ini mengganti konfirmasi operator pada ADR-017.
- Keputusan: label dari beberapa pesanan dibuka sebagai satu dokumen PDF. Paket ditandai **Sudah dicetak** begitu dokumennya terbuka, seperti di Seller Center.
- Dampak: browser tidak dapat mengetahui apakah printer berhasil. Jika kertas macet atau cetakan dibatalkan, statusnya tetap **Sudah dicetak** dan operator memakai **Cetak ulang**.
- Perubahan 28 Desember 2026. WMS mencatat cetak saat pengguna memilih cetak dan PDF berhasil dibuat. Di Android, WMS membuka Cetak Falka dan mengirim PDF terenkripsi sekali pakai. Tautan PDF tetap tersedia jika aplikasi gagal terbuka.
- Label yang gagal diambil dilewati dan tidak ditandai. Label lain tetap dapat dicetak.
- Paket gabungan menghasilkan satu label untuk semua pesanan di dalamnya.

### ADR-022 — Logo Satu atap

- Tanggal: 2026-12-23.
- Status: Dipilih oleh Rifal dari tiga konsep. Menunggu tinjauan Yoseo.
- Keputusan: logo WMS memakai dua sisi atap yang bertemu di atas satu paket, sebagai lambang platform dan seller yang menyatu di satu gudang. Logo dipakai di halaman masuk, sidebar, ikon tab browser, halaman koneksi terputus, dan ikon aplikasi.
- Dampak: `BrandMark` mengikuti token `logo-wall`, `logo-roof`, dan `logo-parcel` untuk mode terang dan gelap. `favicon.svg` dan PNG di `public/icons` memakai warna tetap di atas navy, jadi perubahan bentuk atau warna logo perlu diterapkan di keduanya.
- Kemiripan dengan merek lain belum diperiksa. Periksa sebelum logo didaftarkan sebagai merek.

### ADR-023 — Scan label saat packing

- Tanggal: 2026-12-23.
- Status: Diminta oleh Rifal. Menunggu tinjauan Yoseo.
- Keputusan: halaman Packing membuka satu paket dari nomor resi, nomor paket, atau nomor pesanan. Ketiganya diterima karena label Shopee sandbox memuat nomor pesanan, bukan resi.
- Tombol packing di panel scan aktif setelah semua barang dicocokkan dengan mengetuk baris atau memindai SKU. Pemeriksaan ini membantu operator dan tidak dipaksakan di database. Tombol packing di antrian tetap bisa dipakai tanpa scan.
- Paket gabungan dibuka sekaligus dan ditandai berurutan dari pesanan terlama. Jika salah satu gagal, pesanan sebelumnya tetap tercatat dan panel memuat ulang keadaannya.
- Pesanan batal tetap ditampilkan dengan larangan kirim agar paket yang terlanjur berlabel tidak lolos.
- Dampak: alat scan yang bekerja seperti keyboard dan diakhiri Enter langsung terbaca. Kamera memakai `BarcodeDetector` bawaan browser, jadi tombolnya hanya muncul di perangkat yang mendukung.

### ADR-024 — Isi paket khusus per pesanan

- Tanggal: 2026-12-23.
- Status: Ditetapkan oleh Rifal. Melengkapi ADR-015 dan ADR-016. Sejak ADR-027, Admin Gudang juga dapat mengubah isi paket.
- Keputusan: Owner dan Super Admin dapat mengganti, menambah, atau menghapus barang di dalam paket untuk satu baris pesanan, misalnya celana nomor 35 pada paket ukuran L. Alasan wajib diisi. Isi paket di Produk Master, pesanan lain, dan data marketplace tidak berubah.
- Jumlah yang disimpan adalah total untuk seluruh paket di baris itu. Karena itu, pesanan 2 paket dapat berisi celana 33 ×1 dan celana 35 ×1.
- Stok, packing, scan, dan produksi memakai isi khusus. Isi itu bertahan saat pesanan disinkronkan ulang dan saat isi paket di Produk Master diubah. Batas waktunya sama dengan koreksi lain: sebelum pesanan dipacking.
- Catatan pembeli tetap dibaca orang. WMS tidak menafsirkan ukuran dari teks bebas.
- Dampak: mengoreksi SKU atau jumlah paket setelahnya mengembalikan isinya ke Produk Master.

### ADR-025 — Pesanan berisi barang gudang dan barang seller

- Tanggal: 2026-12-23.
- Status: Penggabungan di gudang ditetapkan oleh Rifal. Rincian penerapan di bawah diusulkan dan perlu ditinjau.
- Keputusan: seller mengirim barang miliknya ke gudang, lalu gudang menggabungkannya dengan barang gudang dalam satu paket.
- Rincian:
  - Produk Master memiliki pilihan **Barang seller**. SKU ini boleh menjadi isi paket, tetapi tidak dihitung dalam stok, potong, jahit, atau finishing. Satu SKU hanya punya satu sumber: gudang atau seller.
  - Baris lain pada pesanan campuran yang SKU-nya kosong, belum terdaftar, atau nonaktif juga ditampilkan sebagai barang dari seller dan harus diperiksa.
  - Admin Gudang, Owner, dan Super Admin menandai penerimaan per barang per pesanan. Server menolak packing sebelum semuanya diterima. Penerimaan tidak berlaku lagi bila jumlah pesanan bertambah melebihi yang diterima.
  - Seller melihat daftar **Kirim ke gudang** untuk tokonya sendiri.
- Dampak: pesanan campuran yang sebelumnya bisa langsung dipacking kini menunggu konfirmasi. WMS tidak mencatat stok titipan barang seller. Pesanan yang hanya berisi barang seller tetap **Tidak diproses gudang**.

### ADR-026 — Seller menandai produk dan mengusulkan isi paket

- Tanggal: 2026-12-23.
- Status: Ditetapkan oleh Rifal. Melengkapi ADR-008 dan ADR-025. SKU barang gudang tetap dibuat di WMS dan diikuti seller.
- Keputusan:
  - Seller menandai varian di katalog tokonya sebagai **Produk saya sendiri**. SKU yang cocok dengan Produk Master tidak dapat ditandai. Owner dan Super Admin dapat menghapus tandanya.
  - Seller mengusulkan isi paket yang mencampur barang gudang dan barangnya. Isi berlaku setelah Owner atau Super Admin menyetujui. Penolakan wajib disertai alasan.
- Rincian penerapan:
  - Paket dan barang seller yang disetujui masuk Produk Master dan terikat ke tokonya. SKU yang sama di toko lain tidak ikut memakai isinya.
  - Satu SKU paket hanya dapat dipakai satu toko. Seller lain harus memakai SKU paket yang berbeda.
  - Barang seller di dalam paket dikenali dari namanya. WMS membuatkan SKU `nama@kode-toko`.
  - Saat mengubah isi paket satu pesanan (ADR-024), Owner atau Super Admin dapat memilih produk yang ditandai seller toko itu atau mengetik nama barangnya. WMS membuat baris Produk Master yang terikat ke toko tersebut, jadi pendaftaran manual tidak diperlukan.
- Dampak: menyetujui usulan langsung mengubah kebutuhan pesanan toko itu yang belum dipacking. Marketplace tidak berubah.

### ADR-027 — Admin Gudang mengelola pesanan

- Tanggal: 2026-12-23.
- Status: Ditetapkan oleh Rifal. Mengubah batas role di ADR-016 dan ADR-024.
- Keputusan: Admin Gudang dapat mengatur pengiriman, mencetak label, scan packing, mengoreksi SKU dan jumlah, serta mengubah isi paket per pesanan. Alasan tetap wajib, dan riwayat mencatat pengoreksinya.
- Batas: Kelola Produk, isi paket bawaan, persetujuan usulan paket, Toko Marketplace, izin atur pengiriman per toko, dan sinkronisasi manual tetap untuk Owner dan Super Admin.
- Dampak: seperti pada Owner, memasukkan barang ke isi paket pesanan dapat menandai SKU itu sebagai **Diproses gudang**, dan nama barang seller yang diketik membuat baris Barang seller untuk toko tersebut.

### ADR-028 — Dahulukan pesanan

- Tanggal: 2026-12-23.
- Status: Ditetapkan oleh Rifal setelah dibahas dengan tim. Melengkapi ADR-011. Urutan siapa cepat dia dapat tetap menjadi aturan bawaan.
- Konteks: pesanan 3 in 1 yang lebih lama menahan jas selama menunggu celana, sehingga pesanan jas saja ikut terlambat walau barangnya ada.
- Keputusan: Admin Gudang, Owner, dan Super Admin dapat mendahulukan pesanan dengan alasan wajib, jika pesanan yang stoknya dipakai memang tidak bisa dikirim tepat waktu.
- Rincian penerapan:
  - Stok hanya diambil dari pesanan yang belum lengkap. Stok pesanan yang sudah siap dipacking tidak bisa diambil. Jika ada beberapa pilihan, stok diambil dari pesanan dengan batas kirim paling longgar.
  - Pesanan hanya bisa didahulukan jika sesudahnya langsung siap dipacking. WMS menampilkan pesanan asal, barang yang masih kurang, tahap produksinya, dan batas kirimnya. Admin yang menilai apakah pesanan itu masih bisa dikirim tepat waktu.
  - Kedua pesanan bertukar giliran untuk barang yang dipindahkan saja. Giliran pesanan lain tidak berubah.
  - Prioritas dapat dibatalkan sebelum dipacking. Prioritas juga lepas jika pesanannya batal.
  - Paket gabungan (Rifal, 24 Desember 2026): hanya ada di TikTok Shop, dan aturan TikTok Shop masih baru sehingga dapat berubah. WMS tidak menggabungkan pesanan karena pembeli atau alamatnya sama. Dasarnya hanya ID paket dari TikTok Shop. Pembatalan satu pesanan tidak membatalkan pesanan lain, karena pembeli bisa salah klik dan memesan dua kali.
  - Rincian penerapan paket gabungan, disetujui Rifal pada 24 Desember 2026: pesanan satu paket yang belum lengkap hanya didahulukan bersama setelah admin memastikan itu bukan pesanan ganda. Server menolak tanpa konfirmasi. Stok pindah hanya jika cukup untuk seluruh paket dan tidak ada barang seller yang masih ditunggu. Pembatalan prioritas dari salah satu pesanan berlaku untuk semuanya, kecuali yang sudah dipacking. Jika satu pesanan batal di marketplace, hanya gilirannya yang lepas.
  - Seller pesanan asal melihat barang dan alasannya di portal seller, tanpa nomor pesanan atau nama toko lain. Riwayat lengkap ada di detail pesanan untuk gudang.
- Contoh: rak berisi 1 jas dan 1 rompi. Pesanan 3 in 1 kurang celana, dan pesanan jas datang kemudian. Setelah pesanan jas didahulukan, pesanan jas siap dipacking dan pesanan 3 in 1 menunggu 1 jas dan 1 celana.

### ADR-029 — Tim produksi dan PIC

- Tanggal: 2026-12-23.
- Status: Ditetapkan oleh Rifal. Melengkapi ADR-013.
- Keputusan:
  - Owner dan Super Admin mengelola daftar penjahit dan tukang potong di menu **Tim**. Mereka hanya dicatat sebagai nama dan tidak memiliki akun WMS.
  - **PIC Hanca** (hanca: barang yang akan diserahkan ke penjahit) mencatat hasil potong beserta tukang potongnya, menyerahkan potongan ke penjahit yang dipilih, dan mencatat setoran ke finishing.
  - **PIC Finishing** memeriksa barang di finishing. Barang yang lolos masuk rak. Barang yang perlu diperbaiki kembali ke **Sedang dijahit** atas nama penjahit yang sama, dengan alasan wajib.
  - Admin Gudang, Owner, dan Super Admin tetap dapat melakukan semua langkah produksi.
- Batas: PIC Finishing memakai menu Beranda, Periksa, Diperbaiki, dan Riwayat. PIC Hanca memakai menu Beranda, Potong, Hanca, Jahit, dan Setor, serta dapat mencetak daftar potong dan daftar jahit. Keduanya tidak mengakses Daftar Pesanan, Antrian Packing, Stok Gudang, atau Tim. Role PIC diberikan Super Admin.
- Dampak:
  - Tukang potong wajib dipilih saat potong dicatat, dan penjahit wajib dipilih saat potongan diserahkan.
  - Barang yang sudah dijahit sebelum daftar tim ada tampil sebagai **Penjahit belum dicatat**.
  - Nama yang dinonaktifkan tidak bisa diberi barang baru, tetapi barang yang masih dipegangnya tetap bisa disetor.
  - Upah belum dihitung.
- Contoh: Asep menerima 3 jas. PIC Finishing meloloskan 2 dan mengembalikan 1 karena kancing lepas. Rak bertambah 2, dan Asep kembali memegang 1 jas dengan catatan tersebut.

### ADR-030 — Terima barang retur

- Tanggal: 2026-12-23.
- Status: Pilihan kondisi barang ditetapkan oleh Rifal. Rincian penerapan menunggu tinjauan Yoseo.
- Keputusan: pemeriksa memilih kondisi setiap barang yang kembali. Barang bagus masuk stok rak. Barang yang bisa diperbaiki masuk stok finishing. Barang tidak layak jual hanya dicatat dan tidak menambah stok.
- Rincian penerapan:
  - Retur dicatat oleh Admin Gudang, Owner, atau Super Admin. Kerusakan wajib ditulis untuk barang yang perlu diperbaiki atau tidak layak jual.
  - Pesanan bisa diterima kembali jika statusnya dikirim, selesai, atau pengembalian. Pesanan gagal kirim atau batal harus sudah dipacking di WMS. Paket yang belum dikirim memakai **Batalkan packing**.
  - Jumlahnya mengikuti barang yang keluar dari rak saat packing. Pesanan yang tidak dipacking lewat WMS memakai isi pesanannya, dan WMS mengingatkan untuk opname.
  - Barang seller dicatat bagus atau tidak layak jual, lalu dikembalikan ke seller. Stok gudang tidak berubah.
  - Status pesanan di marketplace tidak berubah, dan WMS tidak mengurus pengembalian dana.
- Contoh: pembeli mengembalikan 3 jas. 1 bagus, 1 kancingnya lepas, dan 1 sobek. Rak bertambah 1, finishing bertambah 1, dan jas yang sobek hanya tercatat.

### ADR-031 — Pantauan paket retur dari marketplace

- Tanggal: 2026-12-23.
- Status: Kebutuhan ditetapkan oleh Rifal. Batas hari adalah usulan awal yang perlu dikonfirmasi Rifal, Ramdani, dan Yoseo.
- Konteks: resi retur berbeda dari resi kirim. Paket retur bisa hilang di kurir tanpa diketahui, sedangkan uang pembeli sudah dikembalikan.
- Keputusan: WMS mengambil data retur dari API marketplace dan membandingkannya dengan paket yang benar-benar diterima di gudang.
- Rincian penerapan:
  - WMS hanya membaca. Persetujuan, penolakan, dan klaim retur tetap dilakukan di Seller Center.
  - Paket masuk **Belum kembali** jika kurir menyatakannya hilang atau gagal diantar, marketplace mencatatnya sampai lebih dari 1 hari tetapi belum diterima, sudah 14 hari sejak dikirim balik, batas tanggapannya kurang dari 2 hari, atau isinya kurang.
  - Kekurangan hanya dihitung jika seluruh isi pesanan diajukan kembali. Retur sebagian menampilkan isi pengajuan untuk dibandingkan pemeriksa, karena satu barang di marketplace bisa terdiri dari beberapa komponen.
  - Setiap penerimaan ditautkan ke satu retur. Pesanan dengan dua retur tetap memantau paket yang belum sampai.
  - Pesanan yang batal setelah dipacking dan tidak punya data retur ikut dipantau sejak perubahan status terakhirnya.
  - Kasus yang selesai tanpa barang ditutup dengan catatan. Kasus terbuka lagi jika barangnya akhirnya diterima.
- Pembacaan status (bagian dari BR-03, menurut [Data Definition Shopee](https://open.shopee.com/developer-guide/31) dan [Search Returns TikTok](https://partner.tiktokshop.com/docv2/page/search-returns-202309)):

| Arti di WMS                | Shopee (posisi paket)                          | TikTok Shop                                                      |
| -------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- |
| Belum dikirim pembeli      | Belum ada, atau nilai yang belum dikenal       | Menunggu persetujuan atau `AWAITING_BUYER_SHIP`, dan nilai asing |
| Di perjalanan              | `LOGISTICS_PICKUP_DONE`                        | `BUYER_SHIPPED_ITEM`                                             |
| Sampai menurut marketplace | `LOGISTICS_DELIVERY_DONE`                      | `REJECT_RECEIVE_PACKAGE`                                         |
| Uang sudah dikembalikan    | Tidak dibedakan                                | `RETURN_OR_REFUND_REQUEST_SUCCESS` dan `..._COMPLETE`            |
| Hilang atau gagal diantar  | `LOGISTICS_LOST`, `LOGISTICS_DELIVERY_FAILED`  | Tidak disediakan API ini                                         |
| Tidak dipantau             | Refund saja, atau batal/tutup tanpa pengiriman | `REFUND`, ditolak, batal, atau pembeli boleh menyimpan barangnya |

- Batasan: TikTok tidak memberi tahu kapan paket sampai atau hilang, jadi paket TikTok hanya tertangkap lewat batas tanggapan dan batas 14 hari. Shopee tidak mendokumentasikan nilai posisi untuk retur yang diajukan saat paket masih di jalan, jadi retur itu dianggap di perjalanan.
- Contoh: pembeli mengirim balik 2 jas pada 1 Desember. Kurir mencatat paket sampai pada 5 Desember, tetapi gudang tidak pernah menscannya. Pada 6 Desember paket masuk **Belum kembali**.

### ADR-032 — Pesanan manual

- Tanggal: 2026-12-24.
- Status: Alur seller ditetapkan oleh Rifal. Rincian penerapan menunggu konfirmasi Rifal dan tinjauan Yoseo.
- Konteks: seller juga menjual di luar Shopee dan TikTok Shop, dan pesanan itu memakai stok serta produksi gudang yang sama.
- Keputusan:
  - Seller membuat pesanan manual dari portalnya. Admin Gudang, Owner, dan Super Admin juga bisa membuatnya.
  - Barang yang siap masuk antrian packing. Barang yang kurang masuk antrian potong.
  - Setelah barangnya siap, seller diberi tahu lalu memilih **Ambil di gudang** atau **Kirim dari gudang**.
  - Untuk **Kirim dari gudang**, nama penerima, nomor telepon, alamat, dan metode pembayaran wajib diisi. Metodenya **DFOD** (paket dibayar pembeli di tempat) atau **Transfer** (seller transfer langsung ke kurir).
  - Pesanan bisa dibatalkan selama belum dipacking. HPP, Escrow, dan Profit tidak dihitung.
- Rincian penerapan:
  - Pesanan belum bisa dipacking sebelum cara penyerahannya dipilih. Pilihan masih bisa diganti sampai pesanan dipacking. Gudang bisa memilihkannya di detail pesanan.
  - Memilih **Ambil di gudang** menghapus data penerima yang sudah diisi.
  - Seller hanya melihat pesanan manualnya sendiri. Data penerima hanya dibaca seller pemilik dan peran gudang.
  - Pesanan yang diambil di gudang juga ditandai dipacking, karena stok rak berkurang pada langkah itu.
  - Setelah dipacking, gudang menekan **Tandai sudah diserahkan** dan pesanan menjadi **Selesai**, karena tidak ada marketplace yang memperbarui statusnya. Sesudah itu packing tidak bisa dibatalkan, dan barang yang kembali dicatat lewat Retur.
  - Giliran stok mengikuti waktu pesanan dibuat, sesuai [ADR-011](#adr-011--stok-tersedia-dan-cadangan-pesanan). Batas kirim opsional dan berlaku sampai pukul 23.59 WIB.
  - Produk dipilih dari SKU Produk Master yang diproses gudang, termasuk paket. Barang dan paket milik seller belum bisa dipilih.
  - Nomor dibuat WMS dengan pola `MNL-YYMMDD-001` dan bisa diketik di kolom scan packing.
  - WMS belum menyimpan harga, ongkir, kurir, atau nomor resi pesanan manual, dan belum mencetak label alamat.
- Contoh: rak berisi 9 jas. Seller memesan 2 jas, jadi barangnya langsung siap dan seller memilih cara penyerahan. Pesanan 3 kemeja tanpa stok masuk antrian potong, dan pilihan itu baru muncul setelah kemejanya ada di rak.

### ADR-033 — Tanggal batal otomatis

- Tanggal: 2026-12-24.
- Status: Disetujui oleh Rifal. Menunggu tinjauan Yoseo.
- Konteks: gudang perlu tahu pesanan mana yang dibatalkan marketplace hari ini jika tidak dikirim. TikTok Shop mengirim waktunya, sedangkan Shopee hanya mengirim batas kirim.
- Keputusan:
  - TikTok Shop memakai `cancel_order_sla_time`. Jika kosong, WMS tidak memperkirakan.
  - Shopee dihitung dari tanggal batas kirim menurut [artikel Shopee tentang pembatalan otomatis](https://seller.shopee.co.id/edu/article/1092/Menghindari-Pembatalan-Pesanan-Secara-Otomatis) (versi 17 Maret 2026):

| Status Shopee                     | Layanan                     | Batal otomatis             |
| --------------------------------- | --------------------------- | -------------------------- |
| Belum diatur (`READY_TO_SHIP`)    | Semua                       | 1 hari setelah batas kirim |
| Sudah diatur, belum diambil kurir | Next Day, Same Day, Instant | 2 hari setelah batas kirim |
| Sudah diatur, belum diambil kurir | Reguler, Hemat, Kargo, lain | 3 hari setelah batas kirim |

- Rincian penerapan: tanggal Shopee dihitung per hari kalender, karena artikelnya tidak menjelaskan hari Minggu dan libur untuk masa ini. Peringatannya bisa muncul lebih awal dari pembatalan sebenarnya. Pesanan yang masih aktif setelah tanggalnya lewat tetap tampil sebagai **Terancam batal hari ini**.
- Dampak: hanya peringatan. Status, stok, dan produksi baru berubah setelah marketplace membatalkan pesanan.
- Contoh: batas kirim Senin pukul 23.59. Pesanan Shopee yang belum diatur batal Selasa. Pesanan Reguler yang sudah diatur batal Kamis, jadi tampil **Terancam batal besok** pada hari Rabu. Pesanan TikTok Shop dengan batas batal Rabu pukul 23.59 tampil **Terancam batal hari ini** pada hari Rabu beserta sisa waktunya.

### ADR-034 — Potong manual, pembatalan tahap, dan penamaan SKU

- Tanggal: 2026-12-30.
- Status: Ditetapkan oleh Rifal. Menunggu tinjauan Yoseo.
- Keputusan:
  - PIC Hanca, Admin Gudang, Owner, dan Super Admin dapat menambah antrian **Potong untuk stok** per SKU. Antrian ini terpisah dari kebutuhan pesanan dan tidak ikut di daftar potong cetak. Paket dipotong per komponen. Jika pesanan masih membutuhkan SKU yang sama, hasil potong menutup pesanan dulu dan hanya kelebihannya yang mengurangi antrian manual. Contoh: pesanan 3 pcs dan stok 10 pcs, dipotong 10 pcs dari antrian manual, sisa antrian manual 3 pcs.
  - **Tambah Hanca Manual** di Antrian jahit menyerahkan potongan yang terlewat dicatat langsung ke penjahit. WMS mencatat potong dan serah sekaligus, menutup kebutuhan pesanan dulu, lalu mengurangi antrian potong manual yang terlama. Membatalkannya menghapus kedua catatan itu, jadi barang tidak tertinggal di Antrian jahit. Contoh: pesanan 3 pcs dan antrian manual 5 pcs, hanca manual 4 pcs, sisa antrian manual 4 pcs.
  - Setiap catatan potong, serahkan, setor, lolos, dan perbaikan dapat dibatalkan selama barangnya belum dipakai tahap berikutnya. Barang kembali ke tahap sebelumnya, dan catatan asalnya tetap tersimpan dengan tanda batal. Barang yang sedang diperbaiki tidak dapat kembali menjadi potongan. Barang retur dibatalkan lewat penerimaan retur.
  - Hasil potong tidak memilih tukang potong karena mereka bekerja bersama. Penjahit tetap dicatat.
  - Daftar di menu WMS (termasuk Retur), beranda PIC, dan cetakan menyebut barang dengan SKU, bukan nama produk. Barang tanpa SKU dan portal seller tetap memakai nama produk.
- Dampak: hasil potong untuk stok tampil sebagai **Potongan tanpa pesanan** di Antrian jahit dan otomatis dipakai pesanan baru dengan SKU yang sama. Migrasi `20261230090000_production_manual_cut_and_undo.sql` dan `20261230100000_manual_handover.sql`.

## Format entri baru

```markdown
### ADR-NNN — Judul keputusan

- Tanggal keputusan atau usulan (YYYY-MM-DD)
- Status dan pihak yang menyetujui
- Konteks dan opsi yang dipertimbangkan
- Keputusan atau pertanyaan yang masih terbuka
- Dampak pada UI, kontrak, data, dan operasional
- Contoh input dan hasil bila menyangkut aturan bisnis
- Referensi PR, migrasi, atau keputusan yang diganti
```
