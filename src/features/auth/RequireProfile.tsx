import { skipToken, useQuery } from '@tanstack/react-query';
import { CircleAlert, Hand } from 'lucide-react';
import { Navigate, Outlet } from 'react-router';
import { LoadingState } from '@/app/LoadingState';
import { StatusPage } from '@/app/StatusPage';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { useAuth } from './AuthProvider';
import { SignOutButton } from './SignOutButton';

export type Profile = Database['public']['Tables']['profiles']['Row'];

export function RequireProfile() {
  const auth = useAuth();
  const userId = auth.status === 'authenticated' ? auth.userId : null;
  const profile = useQuery({
    queryKey: ['profile', userId],
    queryFn: userId
      ? async ({ signal }) => {
          const { data, error } = await getSupabaseClient()
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .abortSignal(signal)
            .maybeSingle();

          if (error) {
            if (!signal.aborted)
              console.error('Profile query failed.', { code: error.code });
            throw error;
          }

          return data;
        }
      : skipToken,
  });

  if (auth.status === 'anonymous') return <Navigate replace to="/login" />;
  if (auth.status === 'loading' || profile.isPending) return <LoadingState />;

  if (profile.isError) {
    return (
      <StatusPage
        icon={CircleAlert}
        title="Profil gagal dimuat"
        description="Periksa koneksi Anda, lalu coba lagi."
      >
        <Button
          type="button"
          disabled={profile.isFetching}
          onClick={() => void profile.refetch()}
        >
          {profile.isFetching ? 'Memuat…' : 'Coba lagi'}
        </Button>
        <SignOutButton />
      </StatusPage>
    );
  }

  if (!profile.data) return <Navigate replace to="/access-denied" />;
  if (profile.data.role === 'guest') {
    return (
      <StatusPage
        icon={Hand}
        title="Halo! Selamat datang"
        description="Akun Anda masih berstatus Guest. Hubungi Super Admin untuk meminta akses."
      >
        <SignOutButton />
      </StatusPage>
    );
  }

  return <Outlet context={profile.data} />;
}
