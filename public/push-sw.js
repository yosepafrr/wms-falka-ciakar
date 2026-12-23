// Diimpor oleh service worker hasil Workbox untuk menampilkan notifikasi pesanan.
self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Browser mewajibkan notifikasi tampil walau isinya tidak terbaca.
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? 'WMS FALKA CIAKAR', {
      body: message.body ?? 'Ada pembaruan pesanan.',
      tag: message.tag,
      icon: '/icons/pwa-192.png',
      lang: 'id',
      data: { url: message.url ?? '/orders' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    event.notification.data?.url ?? '/orders',
    self.location.origin,
  );
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const open = windows.find(
        (client) => new URL(client.url).origin === self.location.origin,
      );
      if (open) {
        await open.focus();
        // Halaman berpindah lewat router agar isian yang terbuka tidak hilang karena muat ulang.
        open.postMessage({
          type: 'open-order',
          url: target.pathname + target.search,
        });
      } else await self.clients.openWindow(target.href);
    })(),
  );
});
