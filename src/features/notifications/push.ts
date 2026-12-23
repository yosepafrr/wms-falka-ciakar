import { getSupabaseClient } from '@/lib/supabase/client';

const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

export function isPushSupported() {
  return Boolean(
    publicKey?.trim() &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window,
  );
}

async function saveSubscription(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await getSupabaseClient().rpc('save_push_subscription', {
    p_endpoint: endpoint ?? '',
    p_p256dh: keys?.p256dh ?? '',
    p_auth: keys?.auth ?? '',
  });
  if (error) throw new Error('Could not save the push subscription.');
}

/** Mengembalikan status perangkat dan memperbarui pendaftarannya untuk akun yang sedang masuk. */
export async function syncPush(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  await saveSubscription(subscription);
  return true;
}

export async function enablePush(): Promise<'enabled' | 'denied'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('Service worker is not registered.');
  // Langganan lama mungkin memakai kunci yang sudah diganti.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  await saveSubscription(
    await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey?.trim(),
    }),
  );
  return 'enabled';
}

export async function disablePush() {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await getSupabaseClient().rpc('delete_push_subscription', {
    p_endpoint: subscription.endpoint,
  });
}
