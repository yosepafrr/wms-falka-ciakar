import { skipToken, useQuery } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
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
            .select('id, display_name, created_at')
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

  return <Outlet context={profile.data} />;
}
