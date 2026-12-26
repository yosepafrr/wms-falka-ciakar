-- Barang selesai finishing masuk rak dengan jenis mutasi tersendiri (ADR-013).
alter type public.stock_movement_kind add value if not exists 'finish';
