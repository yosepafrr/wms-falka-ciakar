-- Role baru harus di-commit sebelum dipakai oleh fungsi di migrasi berikutnya (ADR-012).
alter type public.profile_role add value if not exists 'seller';
