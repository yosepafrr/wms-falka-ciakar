# Sistem desain

Tablet menjadi acuan utama. Gunakan krem hangat sebagai latar, navy untuk aksi utama dan penekanan, serta warna status hanya ketika membawa informasi operasional. Baseline awal memakai Inter dengan fallback sans-serif sistem, teks isi 16 px, input 16 px, dan skala jarak 4, 8, 12, 16, 24, serta 32 px. Gunakan angka tabular dan perataan kanan untuk kolom kuantitas.

## Tablet portrait dan landscape

| Viewport dalam CSS px     | Pemeriksaan                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 768 × 1024 dan 800 × 1280 | Portrait. Sidebar mulai dalam mode ikon dan bisa diperluas. Judul, pencarian, dan aksi utama dapat digunakan saat filter terbuka.             |
| 1024 × 768 dan 1280 × 800 | Landscape. Sidebar mulai dalam mode lengkap dan bisa diciutkan. Periksa ruang untuk tabel, aksi baris, dan form pada layar yang lebih pendek. |
| 360 × 800 dan 1440 × 900  | Ponsel menggunakan drawer. Desktop menggunakan sidebar yang bisa diciutkan.                                                                   |

- Target sentuh kontrol utama minimal 44 × 44 CSS px, termasuk area klik tombol ikon. Targetkan tinggi baris 48–56 px. Beri jarak antaraksi yang rawan salah tekan.
- Pertahankan fungsi utama setelah rotasi. Jaga konteks daftar ketika detail ditutup. Saat ruang sempit, prioritaskan kolom utama dan sediakan detail untuk kolom tambahan. Jika perlu, batasi gulir horizontal ke kontainer tabel dengan petunjuk yang terlihat.
- Gunakan header tabel yang tetap terlihat jika membantu membaca daftar panjang. Pastikan header dan bilah aksi tidak menutupi formulir atau fokus, termasuk ketika keyboard layar muncul.
- Gunakan label input yang persisten, fokus keyboard yang terlihat, dan nama aksesibel untuk tombol ikon. Aksi harus dapat ditemukan tanpa hover. Untuk kuantitas bilangan bulat, sediakan keyboard numerik dan validasi sesuai kontrak domain yang sudah disepakati.
- Gunakan sidebar mulai lebar 768 CSS px. Simpan pilihan ciut atau lengkap di browser. Saat belum ada pilihan, tampilkan mode ikon di bawah 1024 CSS px agar konten tablet portrait mendapat lebih banyak ruang. Drawer ditutup saat beralih ke lebar tablet.

## Token semantik mode terang dan gelap

Definisikan token di stylesheet global dan hubungkan ke Tailwind serta shadcn/ui sesuai versi repository. Gunakan kelas seperti `bg-background`, `text-foreground`, dan `border-input`. Tempatkan nilai warna di definisi tema. Gunakan `border` untuk garis dekoratif dan `input` untuk batas kontrol yang perlu terlihat. Token `destructive` digunakan untuk aksi destruktif dan `danger` untuk permukaan status galat.

Tabel berikut berisi nilai dasar mode terang. Mode gelap memakai palet navy pada `data-theme="dark"` dengan nama token yang sama. Gunakan token yang tersedia agar komponen menyesuaikan tema. Uji keterbacaan dan indikator fokus di kedua mode.

| Token                                    | Nilai awal            | Penggunaan                                        |
| ---------------------------------------- | --------------------- | ------------------------------------------------- |
| `background` / `foreground`              | `#F6F1E7` / `#1D2939` | Latar aplikasi dan teks utama                     |
| `card` / `card-foreground`               | `#FFFCF6` / `#1D2939` | Kartu dan panel                                   |
| `popover` / `popover-foreground`         | `#FFFCF6` / `#1D2939` | Menu dan panel mengambang                         |
| `primary` / `primary-foreground`         | `#172B46` / `#FFF9EE` | Aksi utama                                        |
| `primary-hover`                          | `#243D5D`             | Aksi utama saat hover dengan `primary-foreground` |
| `secondary` / `secondary-foreground`     | `#EAE1D1` / `#24344A` | Aksi sekunder                                     |
| `muted` / `muted-foreground`             | `#F0E8DB` / `#526074` | Permukaan tenang dan teks pendukung               |
| `accent` / `accent-foreground`           | `#E5EAF0` / `#203A58` | Pilihan aktif atau penekanan ringan               |
| `border` / `input`                       | `#D8D0C2` / `#7D7569` | Garis dekoratif dan batas kontrol                 |
| `ring` / `ring-inverse`                  | `#304F78` / `#FFF9EE` | Indikator fokus pada permukaan terang atau navy   |
| `success` / `success-foreground`         | `#E5F1E9` / `#24543B` | Status berhasil                                   |
| `warning` / `warning-foreground`         | `#FBEDCF` / `#694800` | Perlu perhatian                                   |
| `danger` / `danger-foreground`           | `#F9E5E4` / `#842C32` | Status galat                                      |
| `destructive` / `destructive-foreground` | `#842C32` / `#FFF9EE` | Aksi destruktif                                   |
| `info` / `info-foreground`               | `#E6EDF6` / `#254567` | Informasi operasional                             |

### Kontras

Target WCAG 2.2 AA adalah 4,5:1 untuk teks biasa, 3:1 untuk teks besar, dan 3:1 untuk batas atau indikator visual yang diperlukan untuk mengenali kontrol. Hitung ulang untuk warna yang benar-benar dirender, termasuk hover, fokus, dan opacity. [Kontras teks WCAG](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Kontras nonteks WCAG](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

| Pasangan                                                  |                   Rasio perkiraan |
| --------------------------------------------------------- | --------------------------------: |
| Teks utama pada latar aplikasi                            |                           13,06:1 |
| Teks tombol utama pada navy, default / hover              |                 13,63:1 / 10,54:1 |
| Teks pendukung pada `muted`                               |                            5,26:1 |
| Batas `input` pada latar aplikasi / panel                 |                   4,04:1 / 4,44:1 |
| `ring` pada latar aplikasi / panel                        |                   7,42:1 / 8,15:1 |
| `ring-inverse` pada `primary`                             |                           13,63:1 |
| Teks `success`, `warning`, `danger`, `info` pada latarnya | 7,52:1 / 7,17:1 / 7,27:1 / 8,38:1 |

Gunakan `ring-inverse` jika fokus bersentuhan dengan permukaan navy, atau beri offset terang untuk `ring` pada tombol yang berada di permukaan terang. Sertakan label pada setiap status, misalnya “Sinkronisasi tertunda”, dan ikon bila membantu. Nama serta warna status operasional mengikuti pemetaan yang disepakati tim.

Tombol matahari atau bulan tersedia di kepala dasbor, halaman masuk dan daftar, serta halaman status. Tema awal mengikuti pengaturan perangkat sampai pengguna memilih tema secara manual. Pilihan manual disimpan di browser. Tombol yang dapat digunakan menampilkan kursor pointer saat diarahkan dengan mouse.

## Gaya komponen interaktif

Saat membuat atau mengubah komponen interaktif, gunakan komponen bersama dan token semantik agar tampilannya konsisten di mode terang dan gelap. Cek keadaan normal, hover, fokus keyboard, aktif atau terpilih, dan nonaktif. Tambahkan keadaan memuat, kosong, atau gagal bila pemilihan bergantung pada data.

### Dropdown dan menu

- Gunakan kontrol berlabel dengan batas yang terlihat, sudut membulat, dan ikon panah untuk dropdown. Tampilkan nilai aktif pada kontrol. Untuk panel pilihan kustom, gunakan permukaan tema, bayangan ringan, dan penanda centang atau teks pada opsi terpilih.
- Gunakan `select` native bergaya sesuai tema untuk pilihan sederhana. Gunakan `Select`, `DropdownMenu`, atau combobox bersama sesuai fungsi jika perlu mengatur panel pilihan, menampilkan aksi, atau menyediakan pencarian. Pertahankan dukungan tombol panah, Enter, dan Escape sesuai jenis kontrol.
- Gunakan `components/ui/select.tsx` untuk dropdown toko marketplace, pilihan pencarian Produk Master, dan pilihan role pengguna. Komponen ini memakai Radix Select untuk penempatan panel, navigasi keyboard, dan pengembalian fokus.
- Pastikan kontrol dan opsi punya area sentuh yang nyaman. Jika daftar panjang, batasi tinggi panel dan sediakan gulir di dalamnya. Periksa agar panel tetap terlihat di dekat tepi layar, saat halaman digulir, dan ketika keyboard layar terbuka.

### Dialog dan drawer modal

- Gunakan overlay bersama dengan peredupan dan blur latar yang ringan, misalnya `bg-black/40 backdrop-blur-sm`. Blur diterapkan pada overlay di belakang panel. Gunakan peredupan sebagai fallback jika blur tidak didukung atau menurunkan kelancaran di perangkat sasaran.
- Gunakan permukaan tema untuk panel modal dan pastikan judul, isi, serta aksi utama tetap kontras. Beri fokus awal pada elemen yang sesuai, tahan fokus di dalam modal, dan kembalikan fokus ke pemicu setelah modal ditutup. Sediakan aksi tutup yang bisa dipakai lewat sentuhan dan keyboard.
- Periksa modal dan dropdown di tablet portrait dan landscape dalam kedua mode warna. Gunakan transisi singkat sesuai [panduan animasi](#animasi-dan-transisi) dan hormati preferensi pengguna untuk mengurangi gerakan.

## Animasi dan transisi

Berikan transisi halus pada setiap komponen frontend yang memiliki interaksi atau perubahan keadaan. Komponen statis tetap diam agar tampilan daftar pesanan mudah dipindai.

- Gunakan transisi CSS atau utilitas Tailwind yang sudah tersedia. Terapkan perubahan warna atau opacity sekitar 120–180 ms pada tombol, pilihan, dan kontrol interaktif. Berikan umpan balik saat ditekan agar interaksi juga terasa responsif di layar sentuh.
- Untuk dialog, drawer, menu, dan notifikasi, gunakan fade atau pergeseran pendek sekitar 180–240 ms saat tampil dan ditutup. Utamakan `opacity` dan `transform` untuk gerakan agar tata letak tetap stabil. Hindari `transition-all`, animasi dekoratif berulang, dan animasi muncul ulang pada setiap baris saat data diperbarui.
- Hormati `prefers-reduced-motion` dengan meniadakan atau mempersingkat gerakan non-esensial. Indikator fokus, status, dan umpan balik tetap terlihat. Pastikan animasi tidak menunda aksi, perpindahan fokus, atau pembacaan informasi.
- Perubahan lebar sidebar memakai transisi 280 ms. Ikon tetap di posisi yang sama dan label muncul bertahap setelah sidebar mulai melebar. Tombol di tengah vertikal tepi sidebar memakai lingkaran 36 CSS px dengan area sentuh 44 CSS px. Halaman dasbor muncul dengan fade singkat saat berpindah rute. Penyegaran data pada rute yang sama tidak memicu animasi masuk halaman.

## Komponen bersama

| Lapisan             | Komponen awal dan tanggung jawab                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `components/ui`     | Primitif shadcn seperti `Button`, `Input`, `Dialog`, dan `Sheet`. Sediakan varian terpusat.                               |
| `components/layout` | `AppLayout`, `AppSidebar`, dan `AppHeader` untuk navigasi dan adaptasi antarlayar.                                        |
| `components/shared` | `PageHeader`, `DataTable`, `SearchInput`, `FilterBar`, `Pagination`, `StatusBadge`, `QuantityInput`, dan `ConfirmDialog`. |
| Keadaan bersama     | `EmptyState`, `ErrorState`, dan `LoadingState`. Gunakan teks Indonesia dan aksi pemulihan saat tersedia.                  |

Mulai dari komponen yang dipakai oleh alur pertama. Tambahkan varian pada komponen bersama saat kebutuhan serupa muncul. Kembangkan dengan contoh data uji. Jika tim membuat `/dev/ui` untuk referensi visual, aktifkan rute tersebut hanya di development. Sertakan keadaan memuat, kosong, gagal, offline, dan berhasil saat meninjau fitur yang relevan.
