import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';
import { router } from './router';

function subscribeToConnectivity(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);

  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

function isBrowserOnline() {
  return navigator.onLine;
}

export function PwaStatus() {
  const online = useSyncExternalStore(subscribeToConnectivity, isBrowserOnline);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const [updating, setUpdating] = useState(false);
  const [updateFailed, setUpdateFailed] = useState(false);
  const {
    needRefresh: [updateAvailable, setUpdateAvailable],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, serviceWorkerRegistration) {
      registration.current = serviceWorkerRegistration;
    },
    onRegisterError() {
      console.error('Service worker registration failed.');
    },
  });

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    // Notifikasi yang diklik membuka pesanan di jendela yang sudah terbuka.
    function openOrder(event: MessageEvent<{ type?: string; url?: string }>) {
      if (event.data?.type === 'open-order' && event.data.url)
        void router.navigate(event.data.url);
    }
    navigator.serviceWorker.addEventListener('message', openOrder);
    return () =>
      navigator.serviceWorker.removeEventListener('message', openOrder);
  }, []);

  useEffect(() => {
    function checkForUpdate() {
      if (!navigator.onLine || document.visibilityState !== 'visible') return;
      void registration.current
        ?.update()
        .catch(() => console.warn('Service worker update check failed.'));
    }

    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('online', checkForUpdate);

    return () => {
      document.removeEventListener('visibilitychange', checkForUpdate);
      window.removeEventListener('online', checkForUpdate);
    };
  }, []);

  async function applyUpdate() {
    setUpdating(true);
    setUpdateFailed(false);

    try {
      await updateServiceWorker(true);
    } catch {
      setUpdateFailed(true);
      setUpdating(false);
    }
  }

  if (online && !updateAvailable) return null;

  return (
    <section
      aria-label="Status aplikasi"
      className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 grid gap-3 sm:right-5 desktop:bottom-5 sm:left-auto sm:w-96"
    >
      {!online && (
        <p
          role="status"
          className="rounded-xl border bg-card p-4 text-sm shadow-sm"
        >
          Koneksi terputus. Sambungkan kembali untuk memuat data terbaru.
        </p>
      )}
      {updateAvailable && (
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <p role="status" className="font-semibold">
            Pembaruan tersedia
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Muat ulang saat Anda siap memakai versi terbaru.
          </p>
          {updateFailed && (
            <p role="alert" className="mt-2 text-sm text-danger-foreground">
              Pembaruan gagal. Coba lagi.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void applyUpdate()}
              disabled={!online || updating}
            >
              {updating ? 'Memperbarui…' : 'Muat ulang aplikasi'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setUpdateAvailable(false)}
              disabled={updating}
            >
              Nanti
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
