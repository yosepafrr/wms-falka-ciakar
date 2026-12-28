import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import webpush from 'npm:web-push@3.6.7';
import { SyncError } from '../_shared/marketplace/contracts.ts';
import { shopee } from '../_shared/marketplace/shopee.ts';
import { tiktok } from '../_shared/marketplace/tiktok.ts';
import { sealTokens } from '../_shared/marketplace/security.ts';
import { pushMessages, sendOrderPush } from '../_shared/push.ts';
import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { shippingLabel } from '../shipping-label/handler.ts';

const vapid = webpush.generateVAPIDKeys();
const config = {
  SHOPEE_ENVIRONMENT: 'test',
  SHOPEE_PARTNER_ID: '999999',
  SHOPEE_PARTNER_KEY: 'fixture-shopee-key',
  TIKTOK_APP_KEY: 'fixture-tiktok-key',
  TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
  SUPABASE_URL: 'https://database.example.test',
  SUPABASE_SECRET_KEYS: '',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
  MARKETPLACE_TOKEN_KEY: btoa('0123456789abcdef0123456789abcdef'),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: 'mailto:fixture@example.test',
};

type Call = { url: URL; method: string; body: string };

async function withFetch(
  respond: (call: Call) => Response,
  run: (calls: Call[]) => Promise<void>,
) {
  const original = globalThis.fetch;
  const previous = Object.keys(config).map(
    (key) => [key, Deno.env.get(key)] as const,
  );
  const calls: Call[] = [];
  try {
    for (const [key, value] of Object.entries(config)) Deno.env.set(key, value);
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const call = {
        url: new URL(request.url),
        method: request.method,
        body: await request.text(),
      };
      calls.push(call);
      return respond(call);
    };
    await run(calls);
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

const snapshot = {
  shopId: '123',
  shopCipher: 'fixture-shop',
  orderId: 'ORDER1',
  accessToken: 'fixture-token',
};
const label = { ...snapshot, packageId: 'PKG1', trackingNumber: 'SPXID1' };
const pdf = '%PDF-1.4 fixture';
const times = { create_time: 1796652000, update_time: 1796652000 };

function shopeeOrder(extra: Record<string, unknown>) {
  return {
    response: {
      order_list: [
        {
          ...times,
          order_sn: 'ORDER1',
          order_status: 'PROCESSED',
          item_list: [{ item_name: 'Jas', model_quantity_purchased: 1 }],
          ...extra,
        },
      ],
    },
  };
}

Deno.test('Shopee order carries deadline, message, and tracking', async () => {
  let trackingFails = false;
  await withFetch(
    ({ url }) => {
      if (url.pathname.endsWith('/get_tracking_number')) {
        return trackingFails
          ? Response.json({ error: 'logistics.error' })
          : Response.json({
              error: '',
              response: {
                tracking_number: `SPX-${url.searchParams.get('package_number')}`,
              },
            });
      }
      return Response.json(
        shopeeOrder({
          ship_by_date: 1796700000,
          message_to_seller: ' Tolong cepat ',
          checkout_shipping_carrier: 'Reguler (Cashless)',
          shipping_carrier: 'SPX Standard',
          package_list: [{ package_number: 'PKG1', shipping_carrier: '' }],
        }),
      );
    },
    async () => {
      const expected = {
        shipBy: new Date(1796700000 * 1000).toISOString(),
        cancelBy: null,
        cancelRequested: false,
        buyerMessage: 'Tolong cepat',
        shippingService: 'Reguler (Cashless)',
        shippingCarrier: 'SPX Standard',
        packages: [
          { id: 'PKG1', trackingNumber: 'SPX-PKG1', carrier: 'SPX Standard' },
        ],
      };
      assert.deepEqual((await shopee.getOrder(snapshot)).shipping, expected);
      trackingFails = true;
      expected.packages[0].trackingNumber = null as unknown as string;
      assert.deepEqual((await shopee.getOrder(snapshot)).shipping, expected);
    },
  );
});

Deno.test('Shopee distinguishes pending and final cancellations', async () => {
  for (const status of ['IN_CANCEL', 'CANCELLED', 'READY_TO_SHIP']) {
    await withFetch(
      () => Response.json(shopeeOrder({ order_status: status })),
      async () => {
        const order = await shopee.getOrder(snapshot);
        assert.equal(order.status, status);
        assert.equal(order.shipping.cancelRequested, status === 'IN_CANCEL');
      },
    );
  }
});

Deno.test('Missing shipping details do not reject the order', async () => {
  await withFetch(
    ({ url }) =>
      url.hostname.includes('shopee')
        ? Response.json(shopeeOrder({ ship_by_date: 0, package_list: 'x' }))
        : Response.json({
            code: 0,
            data: {
              orders: [
                {
                  ...times,
                  id: 'ORDER1',
                  status: 'UNPAID',
                  line_items: [{ product_name: 'Jas' }],
                },
              ],
            },
          }),
    async () => {
      const empty = {
        shipBy: null,
        cancelBy: null,
        cancelRequested: false,
        buyerMessage: null,
        shippingService: null,
        shippingCarrier: null,
        packages: [],
      };
      assert.deepEqual((await shopee.getOrder(snapshot)).shipping, empty);
      assert.deepEqual((await tiktok.getOrder(snapshot)).shipping, empty);
    },
  );
});

Deno.test('TikTok order groups tracking by package', async () => {
  await withFetch(
    () =>
      Response.json({
        code: 0,
        data: {
          orders: [
            {
              ...times,
              id: 'ORDER1',
              status: 'AWAITING_COLLECTION',
              rts_sla_time: 1796700000,
              cancel_order_sla_time: 1796800000,
              is_buyer_request_cancel: true,
              buyer_message: 'Bungkus kado',
              delivery_option_name: 'Standar',
              shipping_provider: 'J&T Express',
              tracking_number: 'JX0',
              packages: [{ id: '11' }, { id: '12' }],
              line_items: [
                {
                  product_name: 'Jas',
                  package_id: '11',
                  tracking_number: 'JX11',
                  shipping_provider_name: 'J&T Express',
                },
                { product_name: 'Rompi', package_id: '12' },
              ],
            },
          ],
        },
      }),
    async () => {
      const { shipping } = await tiktok.getOrder(snapshot);
      assert.equal(
        shipping.cancelBy,
        new Date(1796800000 * 1000).toISOString(),
      );
      assert.equal(shipping.cancelRequested, true);
      assert.equal(shipping.buyerMessage, 'Bungkus kado');
      assert.equal(shipping.shippingService, 'Standar');
      assert.deepEqual(shipping.packages, [
        { id: '11', trackingNumber: 'JX11', carrier: 'J&T Express' },
        { id: '12', trackingNumber: null, carrier: 'J&T Express' },
      ]);
    },
  );
});

function shopeeDocuments({ url }: Call) {
  const step = url.pathname.split('/').at(-1);
  if (step === 'download_shipping_document') return new Response(pdf);
  const result =
    step === 'get_shipping_document_parameter'
      ? {
          suggest_shipping_document_type: 'NORMAL_AIR_WAYBILL',
          selectable_shipping_document_type: [
            'NORMAL_AIR_WAYBILL',
            'THERMAL_AIR_WAYBILL',
          ],
        }
      : step === 'get_shipping_document_result'
        ? { status: 'READY' }
        : {};
  return Response.json({ error: '', response: { result_list: [result] } });
}

Deno.test('Labels are downloaded without arranging shipment', async () => {
  await withFetch(shopeeDocuments, async (calls) => {
    assert.equal(new TextDecoder().decode(await shopee.getLabel(label)), pdf);
    assert.deepEqual(
      calls.map(({ url }) => url.pathname.split('/').at(-1)),
      [
        'get_shipping_document_parameter',
        'create_shipping_document',
        'get_shipping_document_result',
        'download_shipping_document',
      ],
    );
    assert.deepEqual(JSON.parse(calls[1].body).order_list, [
      {
        order_sn: 'ORDER1',
        package_number: 'PKG1',
        shipping_document_type: 'THERMAL_AIR_WAYBILL',
        tracking_number: 'SPXID1',
      },
    ]);
  });

  await withFetch(
    ({ url }) =>
      url.hostname === 'open-api.tiktokglobalshop.com'
        ? Response.json({
            code: 0,
            data: { doc_url: 'https://files.example.test/label.pdf' },
          })
        : new Response(pdf),
    async (calls) => {
      await tiktok.getLabel(label);
      assert.equal(
        calls[0].url.pathname,
        '/fulfillment/202309/packages/PKG1/shipping_documents',
      );
      assert.equal(calls[0].method, 'GET');
      assert.equal(
        calls[0].url.searchParams.get('document_type'),
        'SHIPPING_LABEL_AND_PACKING_SLIP',
      );
      assert.equal(calls[0].url.searchParams.get('document_size'), 'A6');
    },
  );
});

Deno.test('A marketplace error body is not treated as a label', async () => {
  await withFetch(
    (call) =>
      call.url.pathname.endsWith('/download_shipping_document')
        ? Response.json({ error: 'logistics.package_print_failed' })
        : shopeeDocuments(call),
    async () => {
      await assert.rejects(
        shopee.getLabel(label),
        (error) =>
          error instanceof SyncError && error.reason === 'provider_rejected',
      );
    },
  );
});

const orderId = 'b3000000-0000-4000-8000-0000000000b1';

function labelCall(role: string | null) {
  return shippingLabel(
    new Request('https://functions.example.test/shipping-label', {
      method: 'POST',
      headers: role ? { authorization: 'Bearer fixture-session' } : {},
      body: JSON.stringify({ orderId, packageId: 'PKG1' }),
    }),
  );
}

Deno.test('Label endpoint checks role, status, and token age', async () => {
  let role = 'warehouse_admin';
  let arranged = true;
  let accessExpiresAt = Math.floor(Date.now() / 1000) + 3600;
  let sealed = '';
  const respond = (call: Call) => {
    const { url } = call;
    if (url.pathname === '/auth/v1/user')
      return Response.json({ id: orderId, aud: 'authenticated' });
    if (url.pathname === '/rest/v1/profiles') return Response.json([{ role }]);
    if (url.pathname.endsWith('/rpc/get_label_request'))
      return Response.json({
        authorizationId: orderId,
        platform: 'shopee',
        shopId: '123',
        accountId: '123',
        shopCipher: null,
        encryptedTokens: sealed,
        orderId: 'ORDER1',
        trackingNumber: 'SPXID1',
        arranged,
      });
    if (url.pathname.endsWith('/rpc/request_order_refresh'))
      return new Response(null, { status: 204 });
    return shopeeDocuments(call);
  };
  await withFetch(respond, async (calls) => {
    const seal = () =>
      sealTokens(
        { accessToken: 'a', refreshToken: 'r', accessExpiresAt },
        'shopee:123',
      );
    sealed = await seal();

    const ok = await labelCall(role);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'application/pdf');
    assert.equal(await ok.text(), pdf);

    assert.equal((await labelCall(null)).status, 401);
    role = 'seller';
    assert.equal((await labelCall(role)).status, 403);
    role = 'owner';
    arranged = false;
    assert.deepEqual(await (await labelCall(role)).json(), {
      code: 'not_arranged',
    });

    arranged = true;
    accessExpiresAt = Math.floor(Date.now() / 1000) - 10;
    sealed = await seal();
    calls.length = 0;
    const expired = await labelCall(role);
    assert.equal(expired.status, 409);
    assert.deepEqual(await expired.json(), { code: 'token_refreshing' });
    assert.ok(
      calls.some(({ url }) => url.pathname.endsWith('/request_order_refresh')),
    );
    assert.ok(!calls.some(({ url }) => url.hostname.includes('shopee')));
  });
});

const event = {
  id: orderId,
  orderId,
  kind: 'new_order' as const,
  externalOrderId: 'ORDER1',
  storeName: 'Toko Uji',
};

Deno.test('Push messages are summarized for large batches', () => {
  assert.equal(pushMessages([event])[0].url, `/orders?order=${orderId}`);
  const many = pushMessages([
    ...Array.from({ length: 4 }, () => event),
    { ...event, kind: 'cancelled' as const },
  ]);
  assert.equal(many.length, 2);
  assert.equal(many[0].body, '4 pesanan baru perlu dikirim.');
});

Deno.test('Goods ready notices only reach sellers', () => {
  const ready = { ...event, kind: 'ready' as const };
  assert.deepEqual(pushMessages([ready]), []);
  assert.equal(pushMessages([ready], 'seller')[0].url, '/seller?view=choice');
});

Deno.test('Sellers only receive push from their own stores', async () => {
  const ownStore = 'a0000000-0000-4000-8000-000000000001';
  const otherStore = 'a0000000-0000-4000-8000-000000000002';
  assert.equal(pushMessages([event], 'seller')[0].url, '/seller?view=all');
  const keys = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )) as CryptoKeyPair;
  const device = {
    p256dh: Buffer.from(
      await crypto.subtle.exportKey('raw', keys.publicKey),
    ).toString('base64url'),
    auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
      'base64url',
    ),
  };
  await withFetch(
    ({ url }) =>
      url.pathname.endsWith('/rpc/claim_push_notifications')
        ? Response.json({
            notifications: [
              { ...event, storeId: ownStore },
              { ...event, storeId: otherStore },
              event,
            ],
            subscriptions: [],
            sellerSubscriptions: [
              {
                ...device,
                endpoint: 'https://fcm.googleapis.com/own',
                storeIds: [ownStore],
              },
              {
                ...device,
                endpoint: 'https://fcm.googleapis.com/none',
                storeIds: [],
              },
            ],
          })
        : new Response(null, { status: 201 }),
    async (calls) => {
      assert.equal(await sendOrderPush(marketplaceDatabase()), 1);
      assert.equal(
        calls.filter(({ url }) => url.pathname === '/own').length,
        1,
      );
      assert.ok(!calls.some(({ url }) => url.pathname === '/none'));
    },
  );
});

Deno.test('Push is encrypted and expired devices are removed', async () => {
  const keys = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )) as CryptoKeyPair;
  const encode = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
  const device = {
    p256dh: encode(
      new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
    ),
    auth: encode(crypto.getRandomValues(new Uint8Array(16))),
  };
  await withFetch(
    ({ url }) => {
      if (url.pathname.endsWith('/rpc/claim_push_notifications'))
        return Response.json({
          notifications: [event],
          subscriptions: [
            { ...device, endpoint: 'https://fcm.googleapis.com/active' },
            { ...device, endpoint: 'https://fcm.googleapis.com/gone' },
          ],
        });
      if (url.pathname === '/active')
        return new Response(null, { status: 201 });
      if (url.pathname === '/gone') return new Response(null, { status: 410 });
      return new Response(null, { status: 204 });
    },
    async (calls) => {
      assert.equal(await sendOrderPush(marketplaceDatabase()), 1);
      const push = calls.find(({ url }) => url.pathname === '/active');
      assert.ok(push && push.body.length > 0);
      assert.ok(!push.body.includes('ORDER1'));
      const removed = calls.find(({ url }) =>
        url.pathname.endsWith('/rpc/remove_push_subscription'),
      );
      assert.deepEqual(JSON.parse(removed?.body ?? '{}'), {
        p_endpoint: 'https://fcm.googleapis.com/gone',
      });
    },
  );
});
