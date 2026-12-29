import { useEffect } from 'react';
import { CircleAlert } from 'lucide-react';
import { Link, useRouteError } from 'react-router';
import { Button, buttonVariants } from '@/components/ui/button';
import { StatusPage } from './StatusPage';

// Hanya coba sekali per rute dalam satu menit, agar gangguan jaringan tidak memicu loop.
async function clearInvalidModules() {
  if (!('caches' in window)) return;
  for (const name of await caches.keys()) {
    if (!name.startsWith('workbox-precache-')) continue;
    const cache = await caches.open(name);
    await Promise.all(
      (await cache.keys()).map(async (request) => {
        const url = new URL(request.url);
        if (
          url.origin !== window.location.origin ||
          !url.pathname.startsWith('/assets/') ||
          !url.pathname.endsWith('.js')
        )
          return;
        const response = await cache.match(request);
        if (response?.headers.get('content-type')?.includes('text/html'))
          await cache.delete(request);
      }),
    );
  }
}

async function retryFailedModule(error: unknown) {
  if (!navigator.onLine || !(error instanceof TypeError)) return;
  if (
    !/failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i.test(
      error.message,
    )
  )
    return;

  const key = 'wms:module-retry:' + window.location.pathname;
  try {
    const now = Date.now();
    if (now - Number(sessionStorage.getItem(key)) < 60_000) return;
    sessionStorage.setItem(key, String(now));
  } catch {
    // Bila penyimpanan diblokir, gunakan tombol Muat ulang.
    return;
  }
  // Versi lama bisa menyimpan halaman HTML dengan nama modul JavaScript.
  await clearInvalidModules().catch(() => {});
  window.location.reload();
}

export function RouteErrorBoundary() {
  const error = useRouteError();

  useEffect(() => {
    console.error('Route failed to load or render.', error);
    void retryFailedModule(error);
  }, [error]);

  return (
    <StatusPage
      icon={CircleAlert}
      title="Halaman gagal dimuat"
      description="Muat ulang halaman untuk mencoba kembali."
    >
      <Button type="button" onClick={() => window.location.reload()}>
        Muat ulang
      </Button>
      <Link className={buttonVariants({ variant: 'outline' })} to="/">
        Ke dasbor
      </Link>
    </StatusPage>
  );
}
