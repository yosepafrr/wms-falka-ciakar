import assert from 'node:assert/strict';
import { shopee } from '../_shared/marketplace/shopee.ts';
import { tiktok } from '../_shared/marketplace/tiktok.ts';
import { processMarketplaceEvents } from '../_shared/marketplace/worker.ts';
import { processOrderPullJobs } from '../_shared/marketplace/order-pull-worker.ts';
import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { sealTokens } from '../_shared/marketplace/security.ts';

const window = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-16T00:00:00.000Z',
};

async function withConfig(
  config: Record<string, string>,
  run: () => Promise<void>,
) {
  const previous = Object.keys(config).map(
    (key) => [key, Deno.env.get(key)] as const,
  );
  const originalFetch = globalThis.fetch;
  try {
    for (const [key, value] of Object.entries(config)) Deno.env.set(key, value);
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

Deno.test('Order list adapters page through order IDs by update time', () =>
  withConfig(
    {
      SHOPEE_ENVIRONMENT: 'test',
      SHOPEE_PARTNER_ID: '123',
      SHOPEE_PARTNER_KEY: 'fixture-shopee',
      TIKTOK_APP_KEY: 'fixture-tiktok',
      TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
    },
    async () => {
      const shop = {
        shopId: '44',
        shopCipher: 'fixture-cipher',
        accessToken: 'fixture-access',
      };
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname.endsWith('get_order_list')) {
          assert.equal(url.searchParams.get('time_range_field'), 'update_time');
          assert.equal(url.searchParams.get('time_from'), '1796083200');
          assert.equal(url.searchParams.get('time_to'), '1797379200');
          assert.equal(url.searchParams.get('shop_id'), '44');
          const first = url.searchParams.get('cursor') === '';
          return Response.json({
            error: '',
            response: {
              order_list: [{ order_sn: first ? '2612A' : '2612B' }],
              more: first,
              next_cursor: first ? '20' : '',
            },
          });
        }
        if (url.pathname.endsWith('/orders/search')) {
          assert.equal(request.method, 'POST');
          assert.equal(url.searchParams.get('shop_cipher'), 'fixture-cipher');
          assert.equal(
            request.headers.get('x-tts-access-token'),
            'fixture-access',
          );
          assert.deepEqual(await request.json(), {
            update_time_ge: 1796083200,
            update_time_lt: 1797379200,
          });
          const token = url.searchParams.get('page_token');
          // ID numerik besar harus tetap utuh sebagai teks.
          return new Response(
            token
              ? '{"code":0,"data":{"orders":[{"id":5799999999999999999}],"next_page_token":""}}'
              : '{"code":0,"data":{"orders":[{"id":"579A"}],"next_page_token":"next"}}',
          );
        }
        throw new Error('Unexpected provider request: ' + url.pathname);
      };

      assert.deepEqual(await shopee.listOrders(shop, window, null), {
        ids: ['2612A'],
        nextCursor: '20',
      });
      assert.deepEqual(await shopee.listOrders(shop, window, '20'), {
        ids: ['2612B'],
        nextCursor: null,
      });
      assert.deepEqual(await tiktok.listOrders(shop, window, null), {
        ids: ['579A'],
        nextCursor: 'next',
      });
      assert.deepEqual(await tiktok.listOrders(shop, window, 'next'), {
        ids: ['5799999999999999999'],
        nextCursor: null,
      });
    },
  ),
);

Deno.test(
  'Shopee order list rejects a page that claims more without a cursor',
  () =>
    withConfig(
      {
        SHOPEE_ENVIRONMENT: 'test',
        SHOPEE_PARTNER_ID: '123',
        SHOPEE_PARTNER_KEY: 'fixture-shopee',
      },
      async () => {
        globalThis.fetch = () =>
          Promise.resolve(
            Response.json({ response: { order_list: [], more: true } }),
          );
        await assert.rejects(
          shopee.listOrders(
            { shopId: '44', shopCipher: null, accessToken: 'fixture-access' },
            window,
            null,
          ),
          { reason: 'invalid_provider_response' },
        );
      },
    ),
);

Deno.test(
  'Order pull worker queues each page and reports provider failures',
  () =>
    withConfig(
      {
        SUPABASE_URL: 'https://supabase.example.invalid',
        SUPABASE_SECRET_KEYS: JSON.stringify({
          default: 'fixture-backend-key',
        }),
        MARKETPLACE_TOKEN_KEY: btoa('01234567890123456789012345678901'),
        SHOPEE_ENVIRONMENT: 'test',
        SHOPEE_PARTNER_ID: '123',
        SHOPEE_PARTNER_KEY: 'fixture-shopee',
      },
      async () => {
        const tokens = {
          accessToken: 'fixture-access',
          refreshToken: 'fixture-refresh',
          accessExpiresAt: Math.floor(Date.now() / 1000) + 3600,
        };
        const claim = {
          authorizationId: crypto.randomUUID(),
          claimId: crypto.randomUUID(),
          storeId: crypto.randomUUID(),
          platform: 'shopee',
          shopId: '44',
          accountId: '44',
          shopCipher: null,
          windowFrom: window.from,
          windowTo: window.to,
          cursor: null,
          requestedAt: window.to,
          encryptedTokens: await sealTokens(tokens, 'shopee:44'),
        };

        for (const providerFails of [false, true]) {
          let claims = 0;
          const completed: unknown[] = [];
          const failed: unknown[] = [];
          globalThis.fetch = async (input, init) => {
            const request = new Request(input, init);
            const url = new URL(request.url);
            if (url.pathname.endsWith('get_order_list')) {
              return providerFails
                ? Response.json({ error: 'error_permission' })
                : Response.json({
                    response: {
                      order_list: [{ order_sn: '2612A' }],
                      more: false,
                    },
                  });
            }
            switch (url.pathname) {
              case '/rest/v1/rpc/claim_order_pull_job':
                return Response.json(claims++ === 0 ? claim : null);
              case '/rest/v1/rpc/complete_order_pull_page':
                completed.push(await request.json());
                return Response.json(true);
              case '/rest/v1/rpc/fail_order_pull_job':
                failed.push(await request.json());
                return new Response(null, { status: 204 });
              default:
                throw new Error('Unexpected request: ' + url.pathname);
            }
          };

          const pages = await processOrderPullJobs(
            marketplaceDatabase(),
            Date.now() + 20_000,
          );
          if (providerFails) {
            assert.equal(pages, 0);
            assert.deepEqual(failed, [
              {
                p_store_id: claim.storeId,
                p_claim_id: claim.claimId,
                p_reason: 'provider_rejected',
              },
            ]);
          } else {
            assert.equal(pages, 1);
            assert.deepEqual(completed, [
              {
                p_store_id: claim.storeId,
                p_claim_id: claim.claimId,
                p_order_ids: ['2612A'],
                p_next_cursor: null,
              },
            ]);
          }
        }
      },
    ),
);

Deno.test(
  'Order detail batches keep IDs separate and ignore unrequested orders',
  () =>
    withConfig(
      {
        SHOPEE_ENVIRONMENT: 'test',
        SHOPEE_PARTNER_ID: '123',
        SHOPEE_PARTNER_KEY: 'fixture-shopee',
        TIKTOK_APP_KEY: 'fixture-tiktok',
        TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
      },
      async () => {
        const shop = {
          shopId: '44',
          shopCipher: 'fixture-cipher',
          accessToken: 'fixture-access',
        };
        const ids = ['A1', 'A2', 'A3'];
        let calls = 0;
        globalThis.fetch = async (input, init) => {
          const url = new URL(new Request(input, init).url);
          calls++;
          const times = { create_time: 1796652000, update_time: 1796652000 };
          const returned = ['A2', 'A1', 'OTHER', 'A3'];
          if (url.pathname.endsWith('get_order_detail')) {
            assert.equal(url.searchParams.get('order_sn_list'), ids.join(','));
            return Response.json({
              response: {
                order_list: returned.map((order_sn) => ({
                  ...times,
                  order_sn,
                  order_status: order_sn === 'A3' ? null : 'READY_TO_SHIP',
                  item_list: [],
                })),
              },
            });
          }
          assert.equal(url.searchParams.get('ids'), ids.join(','));
          return Response.json({
            code: 0,
            data: {
              orders: returned.map((id) => ({
                ...times,
                id,
                status: id === 'A3' ? null : 'AWAITING_SHIPMENT',
                line_items: [],
              })),
            },
          });
        };
        for (const provider of [shopee, tiktok]) {
          const result = await provider.getOrders(shop, ids);
          assert.deepEqual([...result.keys()], ['A2', 'A1']);
        }
        assert.equal(calls, 2);
      },
    ),
);

Deno.test(
  'Worker submits one result per order and lets missing IDs retry',
  () =>
    withConfig(
      {
        SUPABASE_URL: 'https://supabase.example.invalid',
        SUPABASE_SECRET_KEYS: JSON.stringify({
          default: 'fixture-backend-key',
        }),
        MARKETPLACE_TOKEN_KEY: btoa('01234567890123456789012345678901'),
        TIKTOK_APP_KEY: 'fixture-tiktok',
        TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
      },
      async () => {
        const claim = {
          authorizationId: crypto.randomUUID(),
          claimId: crypto.randomUUID(),
          platform: 'tiktok',
          shopId: '44',
          accountId: '44',
          shopCipher: 'fixture-cipher',
          encryptedTokens: await sealTokens(
            {
              accessToken: 'fixture-access',
              refreshToken: 'fixture-refresh',
              accessExpiresAt: Math.floor(Date.now() / 1000) + 3600,
            },
            'tiktok:44',
          ),
          orders: ['A1', 'A2'].map((orderId) => ({
            orderId,
            sourceUpdatedAt: null,
          })),
        };
        let claimed = false;
        let saved = 0;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const url = new URL(request.url);
          if (url.pathname.endsWith('/claim_marketplace_batch')) {
            if (claimed) return Response.json(null);
            claimed = true;
            return Response.json(claim);
          }
          if (url.pathname.endsWith('/finish_marketplace_batch')) {
            const body = await request.json();
            assert.equal(body.p_claim_id, claim.claimId);
            assert.deepEqual(Object.keys(body.p_results), ['A1']);
            assert.equal(body.p_results.A1.status, 'AWAITING_SHIPMENT');
            saved++;
            return Response.json(1);
          }
          assert.equal(url.searchParams.get('ids'), 'A1,A2');
          return Response.json({
            code: 0,
            data: {
              orders: [
                {
                  id: 'A1',
                  status: 'AWAITING_SHIPMENT',
                  create_time: 1796652000,
                  update_time: 1796652000,
                  line_items: [],
                },
              ],
            },
          });
        };
        assert.equal(await processMarketplaceEvents(marketplaceDatabase()), 1);
        assert.equal(saved, 1);
      },
    ),
);
