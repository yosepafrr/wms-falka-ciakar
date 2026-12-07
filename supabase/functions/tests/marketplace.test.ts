import assert from 'node:assert/strict';
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { marketplaceAuthorization } from '../marketplace-authorization/handler.ts';
import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { signHex } from '../_shared/marketplace/security.ts';
import { marketplaceWebhook } from '../_shared/marketplace/webhook.ts';
import { processMarketplaceEvents } from '../_shared/marketplace/worker.ts';

const local = Deno.env.get('MARKETPLACE_TEST_LOCAL') === '1';

Deno.test(
  'Shopee callback verification uses the push partner key',
  async () => {
    const keys = {
      SHOPEE_PARTNER_KEY: 'fixture-shopee-api-key',
      SHOPEE_PUSH_PARTNER_KEY: 'fixture-shopee-push-key',
      SHOPEE_WEBHOOK_URL:
        'https://webhook.example.invalid/functions/v1/shopee-webhook',
    };
    const original = Object.keys(keys).map(
      (name) => [name, Deno.env.get(name)] as const,
    );
    const receive = marketplaceWebhook('shopee');
    const body = '{"code":0}';

    try {
      for (const [name, value] of Object.entries(keys))
        Deno.env.set(name, value);
      for (const [key, separator, status] of [
        [keys.SHOPEE_PUSH_PARTNER_KEY, '', 401],
        [keys.SHOPEE_PUSH_PARTNER_KEY, '|', 200],
        [keys.SHOPEE_PARTNER_KEY, '', 401],
        [keys.SHOPEE_PARTNER_KEY, '|', 401],
      ] as const) {
        const signature = await signHex(
          key,
          keys.SHOPEE_WEBHOOK_URL + separator + body,
        );
        const response = await receive(
          new Request(keys.SHOPEE_WEBHOOK_URL, {
            method: 'POST',
            headers: { authorization: signature },
            body,
          }),
        );
        assert.equal(response.status, status);
      }
    } finally {
      for (const [name, value] of original) {
        if (value === undefined) Deno.env.delete(name);
        else Deno.env.set(name, value);
      }
    }
  },
);

Deno.test({
  name: 'OAuth, signed webhooks, race-safe import, retry and Data API on disposable Supabase',
  ignore: !local,
  async fn() {
    const appUrl = new URL(Deno.env.get('SUPABASE_URL') ?? '');
    assert.ok(
      ['localhost', '127.0.0.1'].includes(appUrl.hostname),
      'Use a disposable local Supabase stack.',
    );

    const config = {
      SHOPEE_ENVIRONMENT: 'test',
      SHOPEE_PARTNER_ID: '999999',
      SHOPEE_PARTNER_KEY: 'fixture-shopee-key',
      SHOPEE_PUSH_PARTNER_KEY: 'fixture-shopee-push-key',
      SHOPEE_WEBHOOK_URL:
        'https://webhook.example.invalid/functions/v1/shopee-webhook',
      SHOPEE_AUTH_CALLBACK_URL:
        'https://webhook.example.invalid/functions/v1/marketplace-authorization/shopee',
      TIKTOK_APP_KEY: 'fixture-tiktok-key',
      TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
      TIKTOK_AUTHORIZATION_URL:
        'https://services.tiktokshop.com/open/authorize?service_id=fixture',
      MARKETPLACE_APP_URL: 'http://localhost:5173',
      MARKETPLACE_TOKEN_KEY: btoa('01234567890123456789012345678901'),
      MARKETPLACE_OWNER_SECRET: 'fixture-owner-secret-for-development-only',
    };
    for (const [key, value] of Object.entries(config)) Deno.env.set(key, value);

    const orderTime = Math.floor(Date.now() / 1000) - 10;
    const nonce = String(Date.now());
    const shopeeShop = nonce;
    const tiktokShop = '7' + nonce + '12345';
    const tiktokOrder = '5' + nonce + '12345';
    const shopeeOrder = 'SHOPEE-' + nonce;
    let shopeeUpdated = orderTime;
    let shopeeStatus = 'READY_TO_SHIP';
    let shopeeRefreshCalls = 0;
    let tiktokFailures = 1;
    const background: Promise<unknown>[] = [];
    const globals = globalThis as typeof globalThis & {
      EdgeRuntime?: { waitUntil(promise: Promise<unknown>): void };
    };
    const originalFetch = globalThis.fetch;
    globals.EdgeRuntime = {
      waitUntil: (promise) => void background.push(promise),
    };

    globalThis.fetch = async (input, init) => {
      const url = new URL(
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      if (url.origin === appUrl.origin) return await originalFetch(input, init);
      if (url.hostname === 'openplatform.sandbox.test-stable.shopee.sg') {
        const shopLevel = url.pathname.startsWith('/api/v2/order/');
        const base =
          config.SHOPEE_PARTNER_ID +
          url.pathname +
          url.searchParams.get('timestamp') +
          (shopLevel ? url.searchParams.get('access_token') + shopeeShop : '');
        assert.equal(
          url.searchParams.get('sign'),
          await signHex(config.SHOPEE_PARTNER_KEY, base),
        );
        if (url.pathname.includes('/auth/')) {
          const body = JSON.parse(String(init?.body));
          assert.equal(String(body.shop_id), shopeeShop);
          if (url.pathname === '/api/v2/auth/token/get') {
            assert.equal(body.code, 'fixture-code');
            return Response.json({
              error: '',
              access_token: 'expired-test-token',
              refresh_token: 'fixture-refresh',
              expire_in: 1,
            });
          }
          assert.equal(body.refresh_token, 'fixture-refresh');
          shopeeRefreshCalls++;
          return Response.json({
            error: '',
            access_token: 'rotated-test-token',
            refresh_token: 'rotated-refresh',
            expire_in: 14400,
          });
        }
        assert.equal(
          url.searchParams.get('access_token'),
          'rotated-test-token',
        );
        assert.equal(url.searchParams.get('order_sn_list'), shopeeOrder);
        return Response.json({
          error: '',
          response: {
            order_list: [
              {
                order_sn: shopeeOrder,
                order_status: shopeeStatus,
                create_time: orderTime,
                update_time: shopeeUpdated,
                item_list: [
                  {
                    item_name: 'Produk Uji Shopee',
                    model_name: 'Navy',
                    model_sku: 'SKU-S',
                    model_quantity_purchased: 3,
                  },
                ],
                recipient_address: { name: 'Data fixture yang harus dibuang' },
              },
            ],
          },
        });
      }
      if (url.hostname === 'auth.tiktok-shops.com') {
        assert.equal(url.pathname, '/api/v2/token/get');
        assert.equal(url.searchParams.get('auth_code'), 'fixture-code');
        return Response.json({
          code: 0,
          data: {
            access_token: 'fixture-tiktok-token',
            refresh_token: 'fixture-tiktok-refresh',
            access_token_expire_in: orderTime + 7200,
            open_id: 'fixture-account-' + nonce,
            user_type: 0,
            granted_scopes: ['seller.authorization.info', 'seller.order.info'],
          },
        });
      }
      assert.equal(url.hostname, 'open-api.tiktokglobalshop.com');
      assert.equal(
        new Headers(init?.headers).get('x-tts-access-token'),
        'fixture-tiktok-token',
      );
      const signature = url.searchParams.get('sign');
      url.searchParams.delete('sign');
      url.searchParams.sort();
      const base =
        url.pathname +
        Array.from(url.searchParams, ([key, value]) => key + value).join('');
      assert.equal(
        signature,
        await signHex(
          config.TIKTOK_APP_SECRET,
          config.TIKTOK_APP_SECRET + base + config.TIKTOK_APP_SECRET,
        ),
      );
      if (url.pathname === '/authorization/202309/shops') {
        return Response.json({
          code: 0,
          data: {
            shops: [
              {
                id: tiktokShop,
                name: 'Toko Uji TikTok',
                cipher: 'fixture-cipher',
              },
            ],
          },
        });
      }
      assert.equal(url.pathname, '/order/202309/orders');
      assert.equal(url.searchParams.get('shop_cipher'), 'fixture-cipher');
      assert.equal(url.searchParams.get('ids'), tiktokOrder);
      if (tiktokFailures-- > 0) return new Response(null, { status: 503 });
      return Response.json({
        code: 0,
        data: {
          orders: [
            {
              id: tiktokOrder,
              status: 'ON_HOLD',
              create_time: orderTime,
              update_time: orderTime,
              line_items: [
                {
                  product_name: 'Produk Uji TikTok',
                  sku_name: 'Krem',
                  seller_sku: 'SKU-T',
                },
              ],
            },
          ],
        },
      });
    };

    const database = marketplaceDatabase();
    async function connect(platform: 'shopee' | 'tiktok') {
      const endpoint = new URL(
        '/functions/v1/marketplace-authorization/' + platform,
        appUrl,
      );
      const forbidden = await marketplaceAuthorization(
        new Request(endpoint, { method: 'POST' }),
      );
      assert.equal(forbidden.status, 401);
      const started = await marketplaceAuthorization(
        new Request(endpoint, {
          method: 'POST',
          headers: { 'x-wms-secret': config.MARKETPLACE_OWNER_SECRET },
        }),
      );
      assert.equal(started.status, 200);
      const authorizationUrl = new URL((await started.json()).authorizationUrl);
      const state =
        platform === 'tiktok'
          ? authorizationUrl.searchParams.get('state')
          : new URL(
              authorizationUrl.searchParams.get('redirect') ?? '',
            ).searchParams.get('state');
      assert.ok(state);
      endpoint.search = new URLSearchParams({
        state,
        code: 'fixture-code',
        shop_id: shopeeShop,
      }).toString();
      const callback = await marketplaceAuthorization(new Request(endpoint));
      assert.equal(callback.status, 303);
      assert.equal(
        callback.headers.get('location'),
        'http://localhost:5173/marketplace-stores',
      );
      assert.equal(
        (await marketplaceAuthorization(new Request(endpoint))).status,
        400,
      );
    }

    async function webhook(
      platform: 'shopee' | 'tiktok',
      raw: string,
      signed = true,
    ) {
      const prefix =
        platform === 'shopee'
          ? `${config.SHOPEE_WEBHOOK_URL}|`
          : config.TIKTOK_APP_KEY;
      const secret =
        platform === 'shopee'
          ? config.SHOPEE_PUSH_PARTNER_KEY
          : config.TIKTOK_APP_SECRET;
      const signature = await signHex(
        secret,
        prefix + (signed ? raw : raw + ' '),
      );
      return await marketplaceWebhook(platform)(
        new Request(new URL('/functions/v1/' + platform + '-webhook', appUrl), {
          method: 'POST',
          body: raw,
          headers: { authorization: signature },
        }),
      );
    }

    function shopeeEvent(updatedAt: number) {
      return JSON.stringify({
        code: 3,
        shop_id: shopeeShop,
        data: { ordersn: shopeeOrder, update_time: updatedAt },
      });
    }

    async function orderRows() {
      const result = await database
        .from('orders')
        .select('external_order_id,source_status,items')
        .in('external_order_id', [shopeeOrder, tiktokOrder]);
      assert.equal(result.error, null);
      assert.ok(result.data);
      return result.data;
    }

    try {
      await connect('shopee');
      await connect('tiktok');
      assert.equal(
        (await webhook('shopee', shopeeEvent(orderTime), false)).status,
        401,
      );
      assert.equal((await webhook('tiktok', '{"type":1}', true)).status, 400);
      assert.equal((await webhook('shopee', '{"code":0}')).status, 200);

      const duplicates = await Promise.all([
        webhook('shopee', shopeeEvent(orderTime)),
        webhook('shopee', shopeeEvent(orderTime)),
      ]);
      assert.deepEqual(
        duplicates.map((response) => response.status),
        [200, 200],
      );
      await Promise.all(background.splice(0));
      assert.equal(shopeeRefreshCalls, 1);
      const initial = await orderRows();
      assert.equal(initial.length, 1);
      assert.deepEqual(initial[0].items, [
        {
          product: 'Produk Uji Shopee',
          variant: 'Navy',
          sku: 'SKU-S',
          quantity: 3,
          productId: null,
          variantId: null,
          imageUrl: null,
        },
      ]);

      shopeeUpdated++;
      shopeeStatus = 'CANCELLED';
      assert.equal(
        (await webhook('shopee', shopeeEvent(shopeeUpdated))).status,
        200,
      );
      await Promise.all(background.splice(0));
      shopeeUpdated--;
      shopeeStatus = 'READY_TO_SHIP';
      assert.equal(
        (
          await webhook(
            'shopee',
            JSON.stringify({
              code: 3,
              shop_id: shopeeShop,
              timestamp: orderTime + 2,
              data: { ordersn: shopeeOrder, update_time: shopeeUpdated },
            }),
          )
        ).status,
        200,
      );
      await Promise.all(background.splice(0));
      assert.equal((await orderRows())[0].source_status, 'CANCELLED');

      const tiktokRaw = `{"type":1,"shop_id":${tiktokShop},"tts_notification_id":"${nonce}","data":{"order_id":"${tiktokOrder}","update_time":${orderTime}}}`;
      assert.equal((await webhook('tiktok', tiktokRaw)).status, 200);
      await Promise.all(background.splice(0));
      assert.equal((await orderRows()).length, 1);
      await new Promise((resolve) => setTimeout(resolve, 15_500));
      assert.equal(await processMarketplaceEvents(database), 1);
      assert.deepEqual(
        (await orderRows()).map((row) => row.source_status).sort(),
        ['CANCELLED', 'ON_HOLD'],
      );

      const publishable =
        Deno.env.get('MARKETPLACE_TEST_PUBLISHABLE_KEY') ?? '';
      const anon = createClient(appUrl.href, publishable, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      assert.equal(
        (await anon.from('orders').select('id')).error?.code,
        '42501',
      );
      assert.ok((await anon.rpc('claim_marketplace_event')).error);
    } finally {
      await Promise.allSettled(background);
      globalThis.fetch = originalFetch;
      delete globals.EdgeRuntime;
      for (const key of Object.keys(config)) Deno.env.delete(key);
    }
  },
});
