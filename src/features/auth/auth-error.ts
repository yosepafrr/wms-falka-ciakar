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

    if (error.code === 'email_not_confirmed') {
      return 'Konfirmasi alamat email melalui tautan yang dikirim sebelum masuk.';
    }
    if (error.code === 'user_banned') {
      return 'Akun belum dapat digunakan. Hubungi pengelola aplikasi.';
    }
  }

  logAuthError('Sign-in', error);
  return 'Layanan masuk sedang terganggu. Coba lagi.';
}

export function getSignUpErrorMessage(error: unknown) {
  if (isAuthError(error)) {
    if (error.status === 429)
      return 'Terlalu banyak percobaan. Coba lagi nanti.';

    if (error.code === 'signup_disabled')
      return 'Pendaftaran belum dibuka. Hubungi pengelola aplikasi.';

    if (error.code === 'weak_password')
      return 'Kata sandi belum memenuhi ketentuan. Coba kata sandi yang lebih kuat.';
  }

  logAuthError('Sign-up', error);
  return 'Pendaftaran belum dapat dilanjutkan. Coba lagi atau hubungi pengelola aplikasi.';
}

export function logAuthError(operation: string, error: unknown) {
  const details = isAuthError(error)
    ? { code: error.code, status: error.status }
    : undefined;
  console.error(`${operation} failed.`, details);
}
