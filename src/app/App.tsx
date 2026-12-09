import { Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { RouterProvider } from 'react-router/dom';
import { Toaster } from 'sonner';
import { Button } from '@/components/ui/button';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { LoadingState } from './LoadingState';
import { StatusPage } from './StatusPage';
import { useTheme } from './ThemeProvider';
import { router } from './router';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

export function App() {
  const { theme } = useTheme();

  if (!isSupabaseConfigured) {
    return (
      <StatusPage
        icon={CircleAlert}
        title="Konfigurasi aplikasi belum siap"
        description="Hubungi pengelola aplikasi untuk memeriksa alamat proyek dan kunci publik Supabase."
      >
        <Button type="button" onClick={() => window.location.reload()}>
          Muat ulang
        </Button>
      </StatusPage>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Suspense fallback={<LoadingState />}>
          <RouterProvider router={router} />
        </Suspense>
      </AuthProvider>
      <Toaster
        theme={theme}
        position="top-right"
        closeButton
        richColors
        containerAriaLabel="Notifikasi"
        toastOptions={{ closeButtonAriaLabel: 'Tutup notifikasi' }}
      />
    </QueryClientProvider>
  );
}
