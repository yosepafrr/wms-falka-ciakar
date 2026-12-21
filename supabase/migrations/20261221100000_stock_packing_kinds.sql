-- Nilai enum baru harus di-commit sebelum dipakai oleh constraint dan fungsi di migrasi berikutnya.
alter type public.stock_movement_kind add value if not exists 'pack';
alter type public.stock_movement_kind add value if not exists 'unpack';
