import assert from 'node:assert/strict';
import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { processReturnSyncJobs } from '../_shared/marketplace/return-worker.ts';
import { sealTokens } from '../_shared/marketplace/security.ts';
import { shopee } from '../_shared/marketplace/shopee.ts';
import { tiktok } from '../_shared/marketplace/tiktok.ts';

const window = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-16T00:00:00.000Z',
};
const shop = {
  shopId: '44',
  shopCipher: 'fixture-cipher',
  accessToken: 'fixture-access',
};
const config = {
  SUPABASE_URL: 'https://supabase.example.invalid',
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'fixture-backend-key' }),
  MARKETPLACE_TOKEN_KEY: btoa('01234567890123456789012345678901'),
  SHOPEE_ENVIRONMENT: 'test',
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'fixture-shopee',
  TIKTOK_APP_KEY: 'fixture-tiktok',
  TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
};

async function withFetch(
  respond: (url: URL, request: Request) => Response | Promise<Response>,
  run: () => Promise<void>,
) {
  const previous = Object.keys(config).map(
    (key) => [key, Deno.env.get(key)] as const,
  );
  const originalFetch = globalThis.fetch;
  try {
    for (const [key, value] of Object.entries(config)) Deno.env.set(key, value);
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      return await respond(new URL(request.url), request);
    };
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

const shopeeReturn = {
  return_sn: '2612150VT13E3MQ',
  order_sn: '2612A',
  status: 'ACCEPTED',
  create_time: 1796083200,
  update_time: 1796169600,
  reason: 'ITEM_NOT_FIT',
  tracking_number: 'RNSHS00177569',
  needs_logistics: true,
  return_solution: 0,
  return_refund_request_type: 0,
  validation_type: 'seller_validation',
  return_seller_due_date: 1796256000,
  user: { email: 'disembunyikan' },
  item: [{ name: 'Jas', item_sku: 'JAS', variation_sku: 'JAS-L', amount: 2 }],
};

Deno.test(
  'Shopee returns keep the raw status and the return tracking number',
  () =>
    withFetch(
      (url) => {
        assert.equal(url.pathname, '/api/v2/returns/get_return_list');
        assert.equal(url.searchParams.get('update_time_from'), '1796083200');
        assert.equal(url.searchParams.get('update_time_to'), '1797379200');
        const first = url.searchParams.get('page_no') === '0';
        return Response.json({
          error: '',
          response: {
            more: first,
            return: first
              ? [shopeeReturn]
              : [
                  {
                    ...shopeeReturn,
                    return_sn: 'R2',
                    validation_type: 'warehouse_validation',
                    return_refund_request_type: 2,
                  },
                  { ...shopeeReturn, return_sn: 'R3', return_solution: 1 },
                ],
          },
        });
      },
      async () => {
        const first = await shopee.listReturns(shop, window, null);
        assert.deepEqual(first, {
          returns: [
            {
              id: '2612150VT13E3MQ',
              orderId: '2612A',
              status: 'ACCEPTED',
              needsGoods: true,
              withCourier: false,
              viaMarketplace: false,
              trackingNumber: 'RNSHS00177569',
              carrier: null,
              reason: 'ITEM_NOT_FIT',
              items: [
                { product: 'Jas', variant: null, sku: 'JAS-L', quantity: 2 },
              ],
              requestedAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-02T00:00:00.000Z',
              respondBy: '2026-12-03T00:00:00.000Z',
            },
          ],
          nextCursor: '1',
        });
        const second = await shopee.listReturns(shop, window, '1');
        assert.equal(second.nextCursor, null);
        assert.deepEqual(
          second.returns.map((entry) => [
            entry.needsGoods,
            entry.withCourier,
            entry.viaMarketplace,
            entry.trackingNumber,
          ]),
          [
            [true, true, true, null],
            [false, false, false, 'RNSHS00177569'],
          ],
        );
      },
    ),
);

Deno.test('Shopee tracking uses the parcel that is sent to the seller', () =>
  withFetch(
    (url) => {
      assert.equal(url.pathname, '/api/v2/returns/get_reverse_tracking_info');
      const direct = url.searchParams.get('return_sn') === 'R1';
      return Response.json({
        response: {
          validation_type: direct
            ? 'seller_validation'
            : 'warehouse_validation',
          reverse_logistics_status: 'LOGISTICS_PICKUP_DONE',
          reverse_logistics_update_time: 1796083200,
          tracking_number: 'KE-SHOPEE',
          post_return_logistics_update_time: direct ? 0 : 1796169600,
          rts_tracking_number: direct ? '' : 'KE-GUDANG',
        },
      });
    },
    async () => {
      assert.deepEqual(await shopee.getReturnTracking?.(shop, 'R1'), {
        id: 'R1',
        logisticsStatus: 'LOGISTICS_PICKUP_DONE',
        updatedAt: '2026-12-01T00:00:00.000Z',
        trackingNumber: 'KE-SHOPEE',
        viaMarketplace: false,
      });
      const returned = await shopee.getReturnTracking?.(shop, 'R2');
      assert.equal(returned?.trackingNumber, 'KE-GUDANG');
      assert.equal(returned?.updatedAt, '2026-12-02T00:00:00.000Z');
      assert.equal(returned?.viaMarketplace, true);
    },
  ),
);

Deno.test('TikTok returns count units and skip refunds without goods', () =>
  withFetch(
    async (url, request) => {
      assert.equal(url.pathname, '/return_refund/202309/returns/search');
      assert.equal(url.searchParams.get('page_size'), '50');
      assert.deepEqual(await request.json(), {
        update_time_ge: 1796083200,
        update_time_lt: 1797379200,
      });
      if (url.searchParams.get('page_token'))
        return Response.json({ code: 0, data: { total_count: 0 } });
      const line = {
        product_name: 'Kemeja',
        sku_name: 'L',
        seller_sku: 'KMJ-L',
      };
      const entry = {
        order_id: '577686530908261117',
        return_type: 'RETURN_AND_REFUND',
        return_status: 'BUYER_SHIPPED_ITEM',
        create_time: 1796083200,
        update_time: 1796169600,
        return_reason_text: 'Tidak pas',
        return_tracking_number: 'JX123',
        return_provider_name: 'J&T Express',
        seller_next_action_response: [
          { action: 'A', deadline: 1796342400 },
          { action: 'B', deadline: 1796256000 },
        ],
        return_line_items: [line, line],
      };
      // ID numerik besar harus tetap utuh sebagai teks.
      return new Response(
        JSON.stringify({
          code: 0,
          data: {
            return_orders: [
              { ...entry, return_id: 'BESAR' },
              { ...entry, return_id: '2', return_type: 'REFUND' },
              { ...entry, return_id: '3', can_buyer_keep_item: true },
            ],
            next_page_token: 'next',
          },
        }).replace('"BESAR"', '4035318504086604100'),
      );
    },
    async () => {
      const { returns, nextCursor } = await tiktok.listReturns(
        shop,
        window,
        null,
      );
      assert.equal(nextCursor, 'next');
      assert.deepEqual(
        returns.map((entry) => entry.needsGoods),
        [true, false, false],
      );
      assert.equal(returns[0].id, '4035318504086604100');
      assert.equal(returns[0].trackingNumber, 'JX123');
      assert.equal(returns[0].respondBy, '2026-12-03T00:00:00.000Z');
      assert.deepEqual(returns[0].items, [
        { product: 'Kemeja', variant: 'L', sku: 'KMJ-L', quantity: 2 },
      ]);
      assert.deepEqual(await tiktok.listReturns(shop, window, 'next'), {
        returns: [],
        nextCursor: null,
      });
    },
  ),
);

Deno.test(
  'Return worker saves lists and tracking, and reports a missing permission',
  async () => {
    const claim = {
      authorizationId: crypto.randomUUID(),
      claimId: crypto.randomUUID(),
      storeId: crypto.randomUUID(),
      platform: 'shopee',
      shopId: '44',
      accountId: '44',
      shopCipher: null,
      phase: 'list',
      windowFrom: window.from,
      windowTo: window.to,
      cursor: null,
      returnIds: [],
    };
    const ids = { p_store_id: claim.storeId, p_claim_id: claim.claimId };
    const queue: unknown[] = [];
    const calls: [string, unknown][] = [];
    let denied = false;
    await withFetch(
      async (url, request) => {
        const name = url.pathname.split('/').at(-1) ?? '';
        if (url.pathname.startsWith('/rest/v1/rpc/')) {
          if (name === 'claim_return_sync_job')
            return Response.json(queue.shift() ?? null);
          calls.push([name, await request.json()]);
          return Response.json(true);
        }
        if (denied) return Response.json({ error: 'error_permission' });
        if (name === 'get_return_list')
          return Response.json({ response: { more: false, return: [] } });
        return url.searchParams.get('return_sn') === 'R1'
          ? Response.json({
              response: { reverse_logistics_status: 'LOGISTICS_LOST' },
            })
          : Response.json({ error: 'returns.return_not_found' });
      },
      async () => {
        const encryptedTokens = await sealTokens(
          {
            accessToken: 'fixture-access',
            refreshToken: 'fixture-refresh',
            accessExpiresAt: Math.floor(Date.now() / 1000) + 3600,
          },
          'shopee:44',
        );
        const deadline = Date.now() + 20_000;
        queue.push(
          { ...claim, encryptedTokens },
          {
            ...claim,
            encryptedTokens,
            phase: 'track',
            returnIds: ['R1', 'R2'],
          },
        );
        assert.equal(
          await processReturnSyncJobs(marketplaceDatabase(), deadline),
          2,
        );
        const empty = {
          updatedAt: null,
          trackingNumber: null,
          viaMarketplace: null,
        };
        assert.deepEqual(calls.splice(0), [
          [
            'complete_return_sync_page',
            { ...ids, p_returns: [], p_next_cursor: null },
          ],
          [
            'complete_return_tracking',
            {
              ...ids,
              p_tracking: [
                { id: 'R1', logisticsStatus: 'LOGISTICS_LOST', ...empty },
                { id: 'R2', logisticsStatus: null, ...empty },
              ],
            },
          ],
        ]);

        denied = true;
        queue.push({ ...claim, encryptedTokens });
        assert.equal(
          await processReturnSyncJobs(marketplaceDatabase(), deadline),
          0,
        );
        assert.deepEqual(calls, [
          ['fail_return_sync_job', { ...ids, p_reason: 'provider_rejected' }],
        ]);
      },
    );
  },
);
