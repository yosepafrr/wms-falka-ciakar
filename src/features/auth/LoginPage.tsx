import { zodResolver } from '@hookform/resolvers/zod';
import { LogIn } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate } from 'react-router';
import { z } from 'zod';
import { Brand } from '@/app/Brand';
import { LoadingState } from '@/app/LoadingState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSupabaseClient } from '@/lib/supabase/client';
import { getSignInErrorMessage } from './auth-error';
import { useAuth } from './AuthProvider';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Alamat email wajib diisi.')
    .pipe(z.email('Masukkan alamat email yang valid.')),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const auth = useAuth();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  async function signIn(values: LoginValues) {
    try {
      const { error } =
        await getSupabaseClient().auth.signInWithPassword(values);
      if (error) throw error;
    } catch (error) {
      setError('root', { message: getSignInErrorMessage(error) });
    }
  }

  if (auth.status === 'loading') return <LoadingState />;
  if (auth.status === 'authenticated') return <Navigate to="/" replace />;

  return (
    <main className="grid min-h-svh place-items-center px-4 py-8">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border bg-card p-6 sm:p-8">
          <Brand />
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">Masuk</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Gunakan akun admin gudang Anda.
          </p>

          <form
            noValidate
            onSubmit={handleSubmit(signIn)}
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
                autoComplete="current-password"
                required
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'login-password-error' : undefined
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
              className="mt-2 w-full"
              disabled={isSubmitting}
            >
              <LogIn aria-hidden />
              {isSubmitting ? 'Sedang masuk…' : 'Masuk'}
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
