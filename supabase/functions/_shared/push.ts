import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import webpush from 'npm:web-push@3.6.7';
import { z } from 'npm:zod@4.6.7';
import { rpc } from './marketplace/database.ts';

const subscriptionSchema = z.object({
  endpoint: z.url(),
  p256dh: z.string(),
  auth: z.string(),
});
const batchSchema = z.object({
  notifications: z.array(
    z.object({
      id: z.uuid(),
      orderId: z.uuid(),
      kind: z.enum(['new_order', 'cancelled', 'ready']),
      storeId: z.uuid().optional(),
      externalOrderId: z.string(),
      storeName: z.string(),
    }),
  ),
  subscriptions: z.array(subscriptionSchema),
  sellerSubscriptions: z
    .array(subscriptionSchema.extend({ storeIds: z.array(z.uuid()) }))
    .default([]),
});
type Notification = z.infer<typeof batchSchema>['notifications'][number];

const titles = {
  new_order: 'Pesanan masuk',
  cancelled: 'Pesanan dibatalkan',
  ready: 'Barang siap, pilih penyerahan',
} as const;

/** Lebih dari tiga peristiwa sejenis diringkas agar perangkat tidak dibanjiri notifikasi. */
export function pushMessages(
  notifications: Notification[],
  audience: 'warehouse' | 'seller' = 'warehouse',
) {
  // Seller tidak memiliki akses ke detail pesanan gudang.
  // Barang siap hanya untuk seller yang harus memilih cara penyerahan.
  const kinds =
    audience === 'seller'
      ? (['new_order', 'cancelled', 'ready'] as const)
      : (['new_order', 'cancelled'] as const);
  return kinds.flatMap((kind) => {
    const listUrl =
      audience === 'warehouse'
        ? '/orders'
        : kind === 'ready'
          ? '/seller?view=choice'
          : '/seller?view=all';
    const group = notifications.filter((entry) => entry.kind === kind);
    if (group.length > 3) {
      return [
        {
          title: titles[kind],
          body:
            kind === 'new_order'
              ? `${group.length} pesanan baru perlu dikirim.`
              : kind === 'ready'
                ? `${group.length} pesanan menunggu pilihan penyerahan.`
                : `${group.length} pesanan dibatalkan.`,
          url: listUrl,
          tag: `${kind}:${group[0].id}`,
        },
      ];
    }
    return group.map((entry) => ({
      title: titles[kind],
      body: `${entry.externalOrderId} · ${entry.storeName}`,
      url: audience === 'seller' ? listUrl : `/orders?order=${entry.orderId}`,
      tag: entry.id,
    }));
  });
}

export async function sendOrderPush(database: SupabaseClient): Promise<number> {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')?.trim();
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')?.trim();
  const subject = Deno.env.get('VAPID_SUBJECT')?.trim();
  if (!publicKey || !privateKey || !subject) return 0;

  let sent = 0;
  try {
    const next = await rpc(database, 'claim_push_notifications');
    if (next === null) return 0;
    const batch = batchSchema.parse(next);
    const warehouseMessages = pushMessages(batch.notifications);
    const deliveries = [
      ...batch.subscriptions.map((device) => ({
        ...device,
        messages: warehouseMessages,
      })),
      // Seller hanya menerima peristiwa dari tokonya sendiri.
      ...batch.sellerSubscriptions.map(({ storeIds, ...device }) => ({
        ...device,
        messages: pushMessages(
          batch.notifications.filter(
            ({ storeId }) =>
              storeId !== undefined && storeIds.includes(storeId),
          ),
          'seller',
        ),
      })),
    ];
    await Promise.all(
      deliveries.flatMap(({ endpoint, p256dh, auth, messages }) =>
        messages.map(async (message) => {
          try {
            const details = webpush.generateRequestDetails(
              { endpoint, keys: { p256dh, auth } },
              JSON.stringify(message),
              {
                TTL: 3600,
                urgency: 'high',
                vapidDetails: { subject, publicKey, privateKey },
              },
            );
            const response = await fetch(details.endpoint, {
              method: 'POST',
              headers: details.headers as Record<string, string>,
              body: new Uint8Array(details.body),
              redirect: 'error',
              signal: AbortSignal.timeout(5000),
            });
            await response.body?.cancel();
            if (response.ok) sent++;
            else if (response.status === 404 || response.status === 410) {
              await rpc(database, 'remove_push_subscription', {
                p_endpoint: endpoint,
              });
            } else {
              console.warn('Push service rejected a notification.', {
                status: response.status,
              });
            }
          } catch {
            console.warn('Push notification could not be sent.');
          }
        }),
      ),
    );
  } catch {
    // Kegagalan push tidak menghentikan pemrosesan pesanan.
    console.error('Order push notifications failed.');
  }
  return sent;
}
