import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import { logAuthError } from './auth-error';

export function SignOutButton() {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const navigate = useNavigate();

  async function signOut() {
    setIsSigningOut(true);

    try {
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
      variant="outline"
      onClick={() => void signOut()}
      disabled={isSigningOut}
    >
      <LogOut aria-hidden />
      {isSigningOut ? 'Sedang keluar…' : 'Keluar'}
    </Button>
  );
}
