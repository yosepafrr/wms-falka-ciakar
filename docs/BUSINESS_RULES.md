# Aturan bisnis

## Alur yang sedang dirancang

1. Sistem memperoleh pesanan serta baris produk dari toko marketplace yang terhubung.
2. Admin melihat pesanan yang relevan dan memeriksa produk serta kuantitas. Sumber dan waktu sinkronisasi perlu terlihat ketika membantu pemeriksaan.
3. Admin menggunakan informasi ketersediaan untuk menentukan tindak lanjut gudang. Perhitungan kebutuhan dan pembuatan pekerjaan produksi menunggu persetujuan pemilik proses.

## Pemisahan informasi

- Pertahankan identitas pesanan per sumber dan toko. Simpan status asli marketplace untuk penelusuran. Terapkan label atau status kerja internal setelah aturan pemetaan disepakati.
- Barang fisik dengan varian yang sama memakai SKU seller yang sama di semua toko Shopee dan TikTok Shop. Tampilkan baris yang belum memiliki SKU agar admin bisa memeriksanya.
- Owner mengatur SKU yang diproses gudang melalui Produk Master. Tampilan **SKU diproses** berisi baris pesanan dengan SKU yang aktif. Baris lain tetap tersimpan dan terlihat di **Semua pesanan**. Filter SKU berlaku per baris di dalam satu pesanan.
- Peristiwa impor yang sama harus aman diproses kembali. Catat kegagalan atau data yang belum terpetakan agar bisa ditinjau. Perlakukan ketiadaan data stok sebagai kondisi yang perlu diperiksa. Nilai nol hanya dipakai bila sumbernya menyatakan nol.
- Stok gudang tahap awal adalah jumlah barang jadi di rak per SKU Produk Master. Saldo hanya berubah melalui catatan Masuk, Keluar, atau Opname. SKU yang belum pernah dicatat tampil sebagai **Belum dicatat**. Stok listing marketplace tidak memengaruhi angka ini.
- Stok tersedia untuk seller adalah stok rak ditambah stok finishing, dikurangi cadangan pesanan yang sudah dibayar dan belum dipacking. Cadangan dibagi berdasarkan urutan waktu pesanan lintas toko. Stok fisik rak berkurang saat paket dipacking. Lihat [ADR-011](DECISIONS.md#adr-011--stok-tersedia-dan-cadangan-pesanan).
- Pesanan boleh didahulukan memakai stok pesanan lama yang belum lengkap, dengan alasan wajib. Stok pesanan yang sudah siap tidak bisa diambil. Lihat [ADR-028](DECISIONS.md#adr-028--dahulukan-pesanan).
- Pesanan marketplace siap dipacking setelah barang siap, pengiriman diatur, dan semua label paket tercatat sudah dicetak. WMS mencatat cetak saat pengguna memilih cetak dan dokumen label berhasil dibuat. Aturan ini juga berlaku saat scan resi.
- Pesanan manual dibuat seller atau gudang dan memesan stok seperti pesanan marketplace. Setelah barangnya siap, cara penyerahannya harus dipilih sebelum dipacking. Lihat [ADR-032](DECISIONS.md#adr-032--pesanan-manual).
- Pesanan dan jumlah potong yang sudah dicetak tidak ikut di cetakan berikutnya sampai cetakannya dibatalkan atau isi pesanannya berubah. Potongan dihitung per SKU, sehingga potongan pesanan batal dipakai untuk pesanan lain.
- SKU paket dihitung per komponen sesuai isi paket di Produk Master. Kekurangan komponen otomatis masuk antrian produksi. Lihat [ADR-015](DECISIONS.md#adr-015--isi-paket-dan-kebutuhan-komponen).
- Koreksi SKU, jumlah, dan isi paket oleh Admin Gudang, Owner, atau Super Admin hanya berlaku di WMS, wajib beralasan, dan tidak menghapus data asli marketplace. Lihat [ADR-016](DECISIONS.md#adr-016--koreksi-produk-pesanan) dan [ADR-027](DECISIONS.md#adr-027--admin-gudang-mengelola-pesanan).
- Penanda tenggat memakai zona waktu Asia/Jakarta dan hanya berlaku untuk pesanan Perlu Dikirim: **Harus dikirim hari ini** atau **Lewat batas kirim**. Pesanan tanpa tenggat tidak diberi penanda.
- Seller memiliki satu atau lebih toko dan hanya melihat pesanan tokonya sendiri. Lihat [ADR-012](DECISIONS.md#adr-012--akun-seller-pemilik-toko).
- Untuk perubahan yang memengaruhi stok atau tindak lanjut gudang, catat aturan, contoh input dan output, serta penanganan perubahan pesanan sebelum merilis fitur.

## Keputusan bisnis terbuka

| ID    | Topik                   | Pertanyaan untuk pemilik proses                                                                                                                            | Contoh untuk validasi                                                                                                                                            |
| ----- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-01 | Alokasi stok            | Tampilkan kebutuhan total per SKU atau alokasikan stok ke setiap order? Jika per order, apa prioritas, kapan stok direservasi, dan kapan dilepas?          | Dua order membutuhkan 3 dan 4 unit SKU sama, sementara stok 5. Tentukan apakah hasilnya hanya kekurangan total 2 atau ada pembagian eksplisit per order.         |
| BR-02 | Batch gudang            | Apa isi satu batch, siapa yang membukanya, dan kapan ditutup atau dibuka ulang? Bagaimana pesanan terlambat, perubahan kuantitas, dan pembatalan diproses? | Pesanan masuk setelah batas waktu dan pembatalan diterima setelah daftar kerja disiapkan. Tentukan masuk batch mana dan apa yang diperbarui.                     |
| BR-03 | Status marketplace      | Status Shopee dan TikTok Shop mana yang masuk daftar kerja? Bagaimana mapping per penyedia, transisi, dan penanganan status asing, pembatalan, atau retur? | Provider mengirim nilai baru atau pembatalan setelah order terlihat. Tentukan label, dampak pada rekap, dan tindak lanjut.                                       |
| BR-04 | Produk dan ketersediaan | Apa sumber stok, satuannya, dan kapan data dianggap usang?                                                                                                 | Dua pesanan dari toko berbeda memiliki SKU yang sama. Keduanya merujuk ke varian fisik yang sama. Jika satu baris belum memiliki SKU, tampilkan untuk diperiksa. |
| BR-05 | Tindak lanjut produksi  | Apakah rekap hanya membantu keputusan atau membuat tugas produksi? Siapa menyetujui, mengoreksi, dan menutup tindak lanjut?                                | Stok berubah sesudah rekap ditinjau. Tentukan apakah rekap dihitung ulang dan bagaimana perubahan dikomunikasikan.                                               |

Untuk menutup keputusan, catat persetujuan pemilik proses dan contoh hasil di [DECISIONS.md](DECISIONS.md). Perbarui dokumen ini dan kaitkan PR implementasi. Selama aturan terbuka, gunakan contoh data uji untuk membahas alternatif. Tunda pengaruhnya terhadap catatan operasional sampai aturan diputuskan.

Impor BOM Falka memakai 3IN1 (JAS, RMP, CLN), JC (JAS, CLN), JR (JAS, RMP), dan RC (RMP, CLN). Warna sama, masing-masing 1 unit. Paket A memakai ukuran yang sama untuk semua komponen. Celana paket P mengikuti XS 27, S 29, M 31, L 33, XL 35, XXL 37, XXXL 39. Aturan JC-W belum ditentukan.
