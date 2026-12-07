import { isAuthError } from '@supabase/supabase-js';

export function getSignInErrorMessage(error: unknown) {
  if (isAuthError(error)) {
    if (error.status === 429)
      return 'Terlalu banyak percobaan. Coba lagi nanti.';

    if (
      error.code === 'invalid_credentials' ||
      error.code === 'user_not_found'
    ) {
      return 'Alamat email atau kata sandi salah.';
    }

    if (error.code === 'email_not_confirmed' || error.code === 'user_banned') {
      return 'Akun belum dapat digunakan. Hubungi pengelola aplikasi.';
    }
  }

  logAuthError('Sign-in', error);
  return 'Layanan masuk sedang terganggu. Coba lagi.';
}

export function logAuthError(operation: string, error: unknown) {
  const details = isAuthError(error)
    ? { code: error.code, status: error.status }
    : undefined;
  console.error(`${operation} failed.`, details);
}
