# Konteks proyek

## Tujuan

WMS Falka Ciakar dirancang untuk membantu admin gudang mengolah pesanan marketplace menjadi daftar kerja yang mudah diperiksa. Admin perlu melihat pesanan, memeriksa ketersediaan barang, dan mengetahui kebutuhan yang perlu ditindaklanjuti. Susun alur agar informasi dan aksi utama cepat ditemukan saat tablet dipakai di meja kerja gudang.

## Pengguna dan tim

| Peran | Kebutuhan |
| --- | --- |
| Admin gudang | Memeriksa pesanan dan kuantitas dari tablet, mencari SKU, memahami kondisi data, dan melanjutkan pekerjaan setelah koneksi pulih. |
| Developer | Menelusuri sinkronisasi, menjaga konsistensi antarmuka, dan menyerahkan perubahan yang mudah ditinjau oleh rekan satu tim. |
| Pemilik proses gudang | Menetapkan perhitungan kebutuhan, cakupan batch, dan arti status untuk tindak lanjut. |

Tim terdiri dari dua developer. Satu bekerja dengan Codex dan satu dengan Claude Code. Pembagian kerja mengikuti modul atau fitur. Standar bersama berlaku untuk keduanya melalui [AGENTS.md](../AGENTS.md).

## Ruang lingkup yang direncanakan

- Integrasi toko dan penerimaan data pesanan Shopee serta TikTok Shop. Backend menerima webhook meskipun aplikasi admin ditutup.
- Tampilan pesanan dan detail baris produk, pencarian, serta filter sesuai data yang tersedia.
- Pengecekan ketersediaan dan rekap kebutuhan sebagai dukungan operasional. Perhitungan dan tindak lanjut produksi mengikuti keputusan pemilik proses.
- Antarmuka bahasa Indonesia, siap dipakai dari tablet portrait dan landscape, dan disajikan sebagai PWA.

Pemasangan PWA dan penggunaan aplikasi selama gangguan jaringan merupakan dua kebutuhan yang berbeda. Baseline yang diusulkan adalah menampilkan status koneksi dan melanjutkan baca atau simpan setelah layanan kembali tersedia. Keputusan terkait penyimpanan data operasional atau antrean perubahan offline dicatat di [log keputusan](DECISIONS.md).

## Validasi bersama admin

- Admin bisa membuka daftar dan detail pesanan, mencari SKU, serta menemukan aksi utama di kedua orientasi.
- Admin bisa membedakan data kosong, koneksi terputus, sinkronisasi tertunda, dan kegagalan simpan.
- Tim bisa menjelaskan asal data marketplace dan penanganan pengiriman event berulang dengan contoh uji.
- Detail alur yang memengaruhi jumlah dan pekerjaan gudang dikonfirmasi melalui [aturan bisnis](BUSINESS_RULES.md).
