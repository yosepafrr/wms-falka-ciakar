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
  - WMS mencatat tahap dan jumlah saja: dipotong, mulai dijahit, setor ke finishing, dan selesai finishing masuk rak. Penjahit, upah, dan bahan belum dicatat.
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
| Perlu Dikirim · Perlu Diproses  | READY_TO_SHIP yang belum dipacking                                      | AWAITING_SHIPMENT yang belum dipacking                       |
| Perlu Dikirim · Telah Diproses  | PROCESSED yang belum dipacking (pengiriman sudah diatur dan punya resi) | AWAITING_COLLECTION, PARTIALLY_SHIPPING yang belum dipacking |
| Perlu Dikirim · Sudah Dipacking | Status Perlu Dikirim yang sudah dipacking di WMS                        | Status Perlu Dikirim yang sudah dipacking di WMS             |
| Dikirim                         | SHIPPED, TO_CONFIRM_RECEIVE                                             | IN_TRANSIT                                                   |
| Selesai                         | COMPLETED                                                               | DELIVERED, COMPLETED                                         |
| Dibatalkan                      | IN_CANCEL, CANCELLED                                                    | CANCELLED                                                    |
| Gagal kirim                     | RETRY_SHIP                                                              | Belum ada status order                                       |
| Pengembalian                    | TO_RETURN                                                               | Belum ada status order                                       |
| Lainnya                         | Status yang belum dikenal                                               | Status yang belum dikenal                                    |

- Tab Perlu Dikirim dibagi Perlu Diproses, Telah Diproses, dan Sudah Dipacking (diputuskan Rifal, 21 Desember 2026). Resi tidak dibaca langsung. Status marketplace di atas baru muncul setelah pengiriman diatur. Pesanan yang dipacking sebelum pengiriman diatur juga masuk Sudah Dipacking.
- Dampak: pesanan Belum dibayar tampil di Daftar Pesanan, berbeda dengan rencana WMS-016. Status asli tetap ditampilkan untuk penelusuran. Gagal kirim dan pengembalian TikTok Shop, serta retur Shopee di luar TO_RETURN, menunggu integrasi Return API sebagai tugas lanjutan.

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
