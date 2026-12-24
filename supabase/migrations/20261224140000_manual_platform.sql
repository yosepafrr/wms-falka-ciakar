-- WMS-044: sumber pesanan yang dicatat langsung di WMS.
-- Nilai enum baru hanya bisa dipakai setelah transaksinya selesai, jadi dipisah dari migrasi berikutnya.
alter type public.marketplace_platform add value if not exists 'manual';
-- Pemberitahuan untuk seller saat barang pesanan manualnya sudah siap.
alter type public.order_notification_kind add value if not exists 'ready';
