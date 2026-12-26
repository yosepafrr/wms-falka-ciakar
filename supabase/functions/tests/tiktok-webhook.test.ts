import assert from 'node:assert/strict';
import { signHex } from '../_shared/marketplace/security.ts';
import { marketplaceWebhook } from '../_shared/marketplace/webhook.ts';

Deno.test('TikTok cancellation requests queue the order again', async () => {
  const keys = {
    TIKTOK_APP_KEY: 'fixture-key',
    TIKTOK_APP_SECRET: 'fixture-secret',
    SUPABASE_URL: 'http://127.0.0.1:1',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
  };
  const original = Object.keys(keys).map(
    (name) => [name, Deno.env.get(name)] as const,
  );
  const originalFetch = globalThis.fetch;
  const queued: unknown[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!request.url.endsWith('/rpc/enqueue_marketplace_event'))
      return Response.json(null);
    queued.push(await request.json());
    return Response.json(true);
  };
  const send = async (payload: unknown) => {
    const body = JSON.stringify(payload);
    const response = await marketplaceWebhook('tiktok')(
      new Request('https://webhook.example.invalid/', {
        method: 'POST',
        headers: {
          authorization: await signHex(
            keys.TIKTOK_APP_SECRET,
            keys.TIKTOK_APP_KEY + body,
          ),
        },
        body,
      }),
    );
    return response.status;
  };
  const event = {
    tts_notification_id: '7327112393057371910',
    shop_id: '7494049642642441621',
    timestamp: 1644412885,
    data: {
      order_id: '576486316948490001',
      cancellations_role: 'BUYER',
      cancel_status: 'CANCELLATION_REQUEST_PENDING',
      cancel_id: '4035318504086604100',
      create_time: 1627587600,
    },
  };

  try {
    for (const [name, value] of Object.entries(keys)) Deno.env.set(name, value);
    assert.equal(await send({ ...event, type: 11 }), 200);
    assert.deepEqual(queued, [
      {
        p_platform: 'tiktok',
        p_shop_id: event.shop_id,
        p_order_id: event.data.order_id,
        p_delivery_key: event.tts_notification_id,
        p_updated_at: null,
      },
    ]);
    // Topik lain diterima tanpa diproses, dan isi yang rusak ditolak.
    assert.equal(await send({ ...event, type: 12 }), 200);
    assert.equal(await send({ ...event, type: 11, data: {} }), 400);
    assert.equal(queued.length, 1);
    // Pekerjaan latar belakang memakai fetch tiruan sampai selesai.
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of original) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
