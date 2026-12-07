# Log keputusan

Gunakan **Ditetapkan** untuk arahan yang sudah diberikan, **Usulan** untuk pilihan yang masih perlu persetujuan, **Terbuka** untuk pertanyaan tanpa pilihan final, dan **Diganti** untuk keputusan yang punya penerus. Status Ditetapkan mencatat arahan proyek. Status implementasi diverifikasi di repository dan lingkungan terkait.

| ID | Status | Keputusan atau pertanyaan | Alasan dan dampak |
| --- | --- | --- | --- |
| ADR-001 | Ditetapkan | `AGENTS.md` menjadi panduan bersama. `CLAUDE.md` mengimpor `@AGENTS.md`. | Kedua developer memulai dari panduan yang sama. Perubahan lintas fitur ditinjau bersama. [Sintaks impor Claude Code](https://code.claude.com/docs/en/memory#import-additional-files) |
| ADR-002 | Ditetapkan | UI tablet-first di portrait dan landscape, dokumentasi serta UI dalam bahasa Indonesia, identifier internal dalam bahasa Inggris. | Admin gudang memakai tablet. Kedua orientasi masuk verifikasi perubahan UI. |
| ADR-003 | Ditetapkan | Gaya minimalis dengan navy dan krem, token semantik, dan komponen bersama. | Aksi dan status konsisten, dengan warna yang dapat dikelola terpusat. |
| ADR-004 | Ditetapkan | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, pnpm, PWA, Cloudflare Pages, serta Supabase Cloud dengan Auth, PostgreSQL, Edge Functions, dan Cron. Docker opsional lokal. | Batas frontend dan backend terdokumentasi. Implementasi deployment mengikuti [arsitektur](ARCHITECTURE.md). |
| ADR-005 | Usulan | Nilai hex, Inter, dan matriks viewport awal di [sistem desain](DESIGN_SYSTEM.md). | Tim dapat memulai dari baseline yang sama, lalu memvalidasi di tablet admin. |
| ADR-006 | Usulan | PWA dengan cache aset statis dan koneksi aktif untuk menyimpan perubahan operasional. | Sinkronisasi perubahan secara offline perlu rancangan konflik, akses, dan pemulihan tersendiri jika kelak dibutuhkan. |
| ADR-007 | Terbuka | Alokasi stok, batch, pemetaan status marketplace, sumber data stok, dan tindak lanjut produksi. | Ikuti pertanyaan dan contoh di [aturan bisnis](BUSINESS_RULES.md). Pemilik proses mengonfirmasi sebelum hasil dipakai dalam operasional. |
| ADR-008 | Ditetapkan | SKU seller konsisten untuk varian fisik yang sama di semua toko Shopee dan TikTok Shop. | SKU dapat menjadi identitas barang lintas toko. Baris tanpa SKU tetap tampil di pesanan dan tidak digabung berdasarkan nama produk. |
| ADR-009 | Ditetapkan | Owner mengelola Produk Master dan mengaktifkan SKU untuk diproses gudang. | Filter diterapkan per baris pesanan. Produk yang belum terdaftar atau nonaktif tetap bisa diperiksa pada tampilan Semua pesanan. |
| ADR-010 | Ditetapkan | Hosting frontend memakai Cloudflare Workers Static Assets dengan integrasi GitHub karena dashboard akun membuka alur Workers Builds. | Menggantikan bagian hosting Cloudflare Pages di ADR-004. Supabase tetap menangani autentikasi, database, dan integrasi backend. |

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
