import { zodResolver } from '@hookform/resolvers/zod';
import { LogIn, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation } from 'react-router';
import { z } from 'zod';
import { Brand } from '@/app/Brand';
import { LoadingState } from '@/app/LoadingState';
import { ThemeToggle } from '@/app/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  getSignInErrorMessage,
  getSignUpErrorMessage,
  logAuthError,
} from './auth-error';
import { useAuth } from './AuthProvider';
import googleLogo from './google-logo.png';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Alamat email wajib diisi.')
    .pipe(z.email('Masukkan alamat email yang valid.')),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

const registrationSchema = loginSchema.extend({
  password: z.string().min(8, 'Kata sandi harus berisi minimal 8 karakter.'),
});

type AuthValues = z.infer<typeof loginSchema>;

type ConfirmationStatus = 'success' | 'error';

export function LoginPage() {
  return <AuthPage mode="login" />;
}

export function RegisterPage() {
  return <AuthPage mode="register" />;
}

export function EmailConfirmationPage() {
  const { hash, search } = useLocation();
  const fragment = new URLSearchParams(hash.slice(1));
  const query = new URLSearchParams(search);
  let emailConfirmation: ConfirmationStatus | undefined;

  if (
    [fragment, query].some(
      (params) => params.has('error') || params.has('error_code'),
    )
  ) {
    emailConfirmation = 'error';
  } else if (
    query.get('code') ||
    (fragment.get('type') === 'signup' && fragment.has('access_token'))
  ) {
    emailConfirmation = 'success';
  }

  return <Navigate to="/login" replace state={{ emailConfirmation }} />;
}

function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const auth = useAuth();
  const location = useLocation();
  const isRegistration = mode === 'register';
  const [submitted, setSubmitted] = useState(false);
  const [startingGoogle, setStartingGoogle] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const googleRetry =
    new URLSearchParams(location.search).get('google') === 'retry';
  const confirmation = (
    location.state as { emailConfirmation?: ConfirmationStatus } | null
  )?.emailConfirmation;
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AuthValues>({
    resolver: zodResolver(isRegistration ? registrationSchema : loginSchema),
    defaultValues: { email: '', password: '' },
  });

  async function submitCredentials(values: AuthValues) {
    try {
      const supabaseAuth = getSupabaseClient().auth;
      const { error } = isRegistration
        ? await supabaseAuth.signUp({
            ...values,
            options: {
              emailRedirectTo: new URL(
                '/auth/confirm-email',
                window.location.origin,
              ).href,
            },
          })
        : await supabaseAuth.signInWithPassword(values);
      if (error) throw error;
      if (isRegistration) {
        reset();
        setSubmitted(true);
      }
    } catch (error) {
      setError('root', {
        message: isRegistration
          ? getSignUpErrorMessage(error)
          : getSignInErrorMessage(error),
      });
    }
  }

  async function continueWithGoogle() {
    setGoogleError('');
    setStartingGoogle(true);

    try {
      const { error } = await getSupabaseClient().auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: new URL('/auth/google', window.location.origin).href,
        },
      });
      if (error) throw error;
    } catch (error) {
      logAuthError('Google sign-in', error);
      setGoogleError('Tidak dapat membuka halaman masuk Google. Coba lagi.');
    } finally {
      setStartingGoogle(false);
    }
  }

  if (auth.status === 'loading') return <LoadingState />;
  if (auth.status === 'authenticated') return <Navigate to="/" replace />;

  return (
    <main className="grid min-h-svh place-items-center px-4 py-8">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border bg-card p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <Brand />
            <ThemeToggle />
          </div>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">
            {submitted
              ? 'Periksa email Anda'
              : isRegistration
                ? 'Daftar akun'
                : 'Masuk'}
          </h1>

          {submitted ? (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              Jika alamat email dapat didaftarkan, Anda akan menerima tautan
              untuk mengonfirmasi akun. Periksa folder spam jika email belum
              muncul.
            </p>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">
                {isRegistration
                  ? 'Gunakan email Anda untuk membuat akun WMS.'
                  : 'Gunakan akun WMS Anda.'}
              </p>

              {!isRegistration && confirmation === 'success' && (
                <p
                  role="status"
                  className="mt-4 rounded-md bg-success px-3 py-2 text-sm text-success-foreground"
                >
                  Email telah dikonfirmasi. Silakan masuk dengan kata sandi
                  Anda.
                </p>
              )}
              {!isRegistration && confirmation === 'error' && (
                <p
                  role="alert"
                  className="mt-4 rounded-md bg-danger px-3 py-2 text-sm text-danger-foreground"
                >
                  Tautan konfirmasi tidak dapat digunakan. Jika email belum
                  dikonfirmasi, coba daftar kembali.
                </p>
              )}

              <form
                noValidate
                onSubmit={handleSubmit(submitCredentials)}
                aria-busy={isSubmitting}
                className="mt-6 space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="login-email">Alamat email</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    required
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={
                      errors.email ? 'login-email-error' : undefined
                    }
                    {...register('email')}
                  />
                  {errors.email && (
                    <p
                      id="login-email-error"
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {errors.email.message}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="login-password">Kata sandi</Label>
                  <Input
                    id="login-password"
                    type="password"
                    autoComplete={
                      isRegistration ? 'new-password' : 'current-password'
                    }
                    required
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={
                      errors.password
                        ? 'login-password-error'
                        : isRegistration
                          ? 'registration-password-hint'
                          : undefined
                    }
                    {...register('password')}
                  />
                  {errors.password && (
                    <p
                      id="login-password-error"
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {errors.password.message}
                    </p>
                  )}
                  {isRegistration && !errors.password && (
                    <p
                      id="registration-password-hint"
                      className="text-sm text-muted-foreground"
                    >
                      Minimal 8 karakter.
                    </p>
                  )}
                </div>
                {errors.root?.message && (
                  <p
                    role="alert"
                    className="rounded-md bg-danger px-3 py-2 text-sm font-medium text-danger-foreground"
                  >
                    {errors.root.message}
                  </p>
                )}
                <Button
                  type="submit"
                  className="mt-2 w-full transition-colors duration-150 active:opacity-80 motion-reduce:transition-none"
                  disabled={isSubmitting || startingGoogle}
                >
                  {isRegistration ? (
                    <UserPlus aria-hidden />
                  ) : (
                    <LogIn aria-hidden />
                  )}
                  {isRegistration
                    ? isSubmitting
                      ? 'Mendaftarkan akun…'
                      : 'Daftar'
                    : isSubmitting
                      ? 'Sedang masuk…'
                      : 'Masuk'}
                </Button>
              </form>
              <div className="mt-4 space-y-2">
                {(googleError || googleRetry) && (
                  <p
                    role="alert"
                    className="rounded-md bg-danger px-3 py-2 text-sm text-danger-foreground"
                  >
                    {googleError ||
                      'Masuk dengan Google dibatalkan atau tidak berhasil. Silakan coba lagi.'}
                  </p>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full border-[#747775] bg-white text-[#1f1f1f] transition-colors duration-150 hover:border-ring hover:bg-white hover:text-[#1f1f1f] active:border-ring motion-reduce:transition-none"
                  onClick={() => void continueWithGoogle()}
                  disabled={isSubmitting || startingGoogle}
                >
                  <img
                    src={googleLogo}
                    alt=""
                    width={20}
                    height={20}
                    className="shrink-0"
                  />
                  {startingGoogle
                    ? 'Membuka Google…'
                    : 'Lanjutkan dengan Google'}
                </Button>
              </div>
            </>
          )}
          <Button
            asChild
            variant="outline"
            className="mt-4 w-full transition-colors duration-150 active:opacity-80 motion-reduce:transition-none"
          >
            <Link to={isRegistration ? '/login' : '/register'}>
              {isRegistration ? 'Kembali ke halaman masuk' : 'Daftar akun'}
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
