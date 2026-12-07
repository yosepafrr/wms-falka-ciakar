import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthProvider';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { StatusPage } from './StatusPage';

export function AccessDeniedPage() {
  const auth = useAuth();

  return (
    <StatusPage
      icon={ShieldAlert}
      title="Akses ditolak"
      description="Akun Anda tidak memiliki izin untuk membuka halaman ini."
    >
      {auth.status === 'authenticated' && <SignOutButton />}
      {auth.status === 'anonymous' && (
        <Link className={buttonVariants()} to="/login">
          Ke halaman masuk
        </Link>
      )}
    </StatusPage>
  );
}
