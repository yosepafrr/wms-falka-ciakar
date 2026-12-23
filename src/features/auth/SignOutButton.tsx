import { useState, type ComponentProps } from 'react';
import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { disablePush } from '@/features/notifications/push';
import { getSupabaseClient } from '@/lib/supabase/client';
import { logAuthError } from './auth-error';

export function SignOutButton({
  className,
  variant = 'outline',
}: Pick<ComponentProps<typeof Button>, 'className' | 'variant'>) {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const navigate = useNavigate();

  async function signOut() {
    setIsSigningOut(true);

    try {
      // Perangkat yang sudah keluar tidak lagi menerima notifikasi pesanan.
      await disablePush().catch(() =>
        console.warn('Push subscription could not be removed.'),
      );
      const { error } = await getSupabaseClient().auth.signOut({
        scope: 'local',
      });
      if (error) throw error;
      void navigate('/login', { replace: true });
    } catch (error) {
      logAuthError('Sign-out', error);
      toast.error('Gagal keluar. Coba lagi.');
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      className={className}
      onClick={() => void signOut()}
      disabled={isSigningOut}
    >
      <LogOut aria-hidden />
      {isSigningOut ? 'Sedang keluar…' : 'Keluar'}
    </Button>
  );
}
