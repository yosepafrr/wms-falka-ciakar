import { z } from 'npm:zod@4.6.7';
import {
  externalId,
  parsePayload,
  type Platform,
  timestamp,
} from './contracts.ts';
import { marketplaceDatabase, rpc } from './database.ts';
import {
  BodyTooLarge,
  readWebhookBody,
  requiredEnv,
  sha256,
  verifyHex,
} from './security.ts';
import { processMarketplaceEvents } from './worker.ts';

// 1 = status pesanan berubah, 11 = permintaan pembatalan berubah. Keduanya hanya sinyal untuk mengambil ulang pesanan.
const tiktokOrderTopics = [1, 11];
const tiktokTopic = z.object({ type: z.number().int() });
const tiktokOrderEvent = z.object({
  shop_id: externalId,
  tts_notification_id: externalId,
  data: z.object({ order_id: externalId, update_time: timestamp.optional() }),
});
const shopeeTopic = z.object({ code: z.number().int() });
const shopeeOrderEvent = z.object({
  shop_id: externalId,
  data: z.object({
    ordersn: externalId.optional(),
    order_sn: externalId.optional(),
    update_time: timestamp.optional(),
  }),
});

async function parseEvent(platform: Platform, raw: string) {
  const payload = parsePayload(raw);
  if (platform === 'tiktok') {
    if (!tiktokOrderTopics.includes(tiktokTopic.parse(payload).type))
      return null;
    const event = tiktokOrderEvent.parse(payload);
    return {
      shopId: event.shop_id,
      orderId: event.data.order_id,
      deliveryKey: event.tts_notification_id,
      updatedAt: event.data.update_time,
    };
  }

  if (shopeeTopic.parse(payload).code !== 3) return null;
  const event = shopeeOrderEvent.parse(payload);
  const orderId = event.data.ordersn ?? event.data.order_sn;
  if (!orderId) throw new Error('Shopee order reference is missing.');
  return {
    shopId: event.shop_id,
    orderId,
    deliveryKey: await sha256(raw),
    updatedAt: event.data.update_time,
  };
}

export function marketplaceWebhook(platform: Platform) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST')
      return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const signature = request.headers.get('authorization');
    if (!signature) return new Response(null, { status: 401 });

    let raw: string;
    try {
      raw = await readWebhookBody(request);
    } catch (error) {
      return new Response(null, {
        status: error instanceof BodyTooLarge ? 413 : 400,
      });
    }

    try {
      const secret = requiredEnv(
        platform === 'shopee' ? 'SHOPEE_PUSH_PARTNER_KEY' : 'TIKTOK_APP_SECRET',
      );
      const prefix = requiredEnv(
        platform === 'shopee' ? 'SHOPEE_WEBHOOK_URL' : 'TIKTOK_APP_KEY',
      );
      const signedContent =
        platform === 'shopee' ? `${prefix}|${raw}` : prefix + raw;
      if (!(await verifyHex(secret, signedContent, signature)))
        return new Response(null, { status: 401 });

      let event;
      try {
        event = await parseEvent(platform, raw);
      } catch {
        return new Response(null, { status: 400 });
      }
      if (event === null) return new Response(null, { status: 200 });

      const database = marketplaceDatabase();
      const queued = await rpc(database, 'enqueue_marketplace_event', {
        p_platform: platform,
        p_shop_id: event.shopId,
        p_order_id: event.orderId,
        p_delivery_key: event.deliveryKey,
        p_updated_at: event.updatedAt ?? null,
      });
      if (queued !== true) {
        if (platform === 'shopee') {
          console.warn('Shopee webhook shop is not linked.', {
            shopId: event.shopId,
          });
        }
        return new Response(null, { status: 503 });
      }

      const runtime = (
        globalThis as typeof globalThis & {
          EdgeRuntime?: { waitUntil(promise: Promise<unknown>): void };
        }
      ).EdgeRuntime;
      const work = processMarketplaceEvents(database).catch(() =>
        console.error('Marketplace background processing failed.', {
          platform,
        }),
      );
      runtime?.waitUntil(work);
      return new Response(null, { status: 200 });
    } catch {
      console.error('Marketplace webhook could not be acknowledged.', {
        platform,
      });
      return new Response(null, { status: 503 });
    }
  };
}
