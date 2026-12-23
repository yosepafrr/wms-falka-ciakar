import assert from 'node:assert/strict';
import { sealTokens } from '../_shared/marketplace/security.ts';
import { arrangeShipment } from '../arrange-shipment/handler.ts';

const id = 'b3000000-0000-4000-8000-0000000000b1';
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
};
type Call = { url: URL; method: string; body: string };
type State = {
  platform: 'shopee' | 'tiktok';
  role: string;
  enabled: boolean;
  ready: boolean;
  expired: boolean;
  start: unknown;
  provider: (call: Call) => Response;
};

const parameter = {
  info_needed: { dropoff: [], pickup: ['address_id', 'pickup_time_id'] },
  dropoff: null,
  pickup: {
    address_list: [
      { address_id: 5, address: 'Gudang lama', address_flag: [] },
      {
        address_id: 6,
        address: 'Jl. Contoh 1',
        city: 'Bandung',
        address_flag: ['pickup_address'],
        time_slot_list: [
          { date: 1796700000, time_text: '09:00-12:00', pickup_time_id: 'T1' },
          { date: 1796786400, pickup_time_id: 'T2', flags: ['recommended'] },
        ],
      },
    ],
  },
};
const accepted = ({ url }: Call) =>
  url.pathname.endsWith('/get_shipping_parameter')
    ? Response.json({ error: '', response: parameter })
    : Response.json({ error: '', message: '' });

async function scenario(
  changes: Partial<State>,
  run: (
    send: (body?: Record<string, unknown>) => Promise<Response>,
    calls: Call[],
    state: State,
  ) => Promise<void>,
) {
  const state: State = {
    platform: 'shopee',
    role: 'warehouse_admin',
    enabled: true,
    ready: true,
    expired: false,
    start: { id },
    provider: accepted,
    ...changes,
  };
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
      const path = call.url.pathname;
      if (path === '/auth/v1/user')
        return Response.json({ id, aud: 'authenticated' });
      if (path === '/rest/v1/profiles')
        return Response.json([{ role: state.role }]);
      if (path.endsWith('/get_shipment_request'))
        return Response.json({
          authorizationId: id,
          platform: state.platform,
          shopId: '123',
          accountId: '123',
          shopCipher: 'cipher',
          orderId: 'ORDER1',
          ready: state.ready,
          enabled: state.enabled,
          encryptedTokens: await sealTokens(
            {
              accessToken: 'a',
              refreshToken: 'r',
              accessExpiresAt:
                Math.floor(Date.now() / 1000) + (state.expired ? -10 : 3600),
            },
            `${state.platform}:123`,
          ),
        });
      if (path.endsWith('/begin_shipment')) return Response.json(state.start);
      if (path.startsWith('/rest/')) return new Response(null, { status: 204 });
      return state.provider(call);
    };
    await run(
      (body = {}) =>
        arrangeShipment(
          new Request('https://functions.example.test/arrange-shipment', {
            method: 'POST',
            headers: { authorization: 'Bearer fixture-session' },
            body: JSON.stringify({ orderId: id, packageId: 'PKG1', ...body }),
          }),
        ),
      calls,
      state,
    );
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

const providerCalls = (calls: Call[]) =>
  calls.filter(({ url }) => !url.hostname.startsWith('database.'));
const finished = (calls: Call[]) =>
  JSON.parse(
    calls.find(({ url }) => url.pathname.endsWith('/finish_shipment'))?.body ??
      'null',
  );
const pickup = {
  method: 'pickup',
  addressId: '9007199254740993',
  pickupTimeId: 'T2',
};

Deno.test('Shopee options are read without arranging shipment', async () => {
  await scenario({}, async (send, calls, state) => {
    const { options } = await (await send()).json();
    assert.deepEqual(
      options.map((option: Record<string, unknown>) => [
        option.method,
        option.addressId,
        option.pickupTimeId,
        option.recommended,
      ]),
      [
        ['pickup', '6', 'T1', false],
        ['pickup', '6', 'T2', true],
        ['pickup', '5', null, false],
        ['dropoff', undefined, undefined, false],
      ],
    );
    assert.equal(options[0].address, 'Jl. Contoh 1, Bandung');
    assert.deepEqual(
      providerCalls(calls).map(({ method }) => method),
      ['GET'],
    );
    assert.equal(finished(calls), null);

    // Isian yang tidak disediakan API tidak ditawarkan.
    state.provider = () =>
      Response.json({
        error: '',
        response: {
          info_needed: { dropoff: ['branch_id'], pickup: ['tracking_number'] },
        },
      });
    assert.deepEqual(await (await send()).json(), { options: [] });
  });
});

Deno.test('Shipment is sent with the chosen method', async () => {
  await scenario({}, async (send, calls) => {
    assert.equal((await send({ choice: pickup })).status, 200);
    const [call] = providerCalls(calls);
    assert.equal(call.url.pathname, '/api/v2/logistics/ship_order');
    // Angka besar tidak boleh dibulatkan.
    assert.equal(
      call.body,
      '{"order_sn":"ORDER1","package_number":"PKG1","pickup":{"address_id":9007199254740993,"pickup_time_id":"T2"}}',
    );
    assert.equal(finished(calls).p_status, 'succeeded');
    calls.length = 0;
    await send({ choice: { method: 'dropoff' } });
    assert.deepEqual(JSON.parse(providerCalls(calls)[0].body).dropoff, {});
    assert.equal((await send({ choice: { method: 'default' } })).status, 400);
  });

  await scenario(
    {
      platform: 'tiktok',
      provider: () => Response.json({ code: 0, data: {}, message: 'Success' }),
    },
    async (send, calls) => {
      const { options } = await (await send()).json();
      assert.equal(options[0].method, 'default');
      assert.equal(providerCalls(calls).length, 0);
      assert.equal((await send({ choice: { method: 'default' } })).status, 200);
      const [call] = providerCalls(calls);
      assert.equal(call.url.pathname, '/fulfillment/202309/packages/PKG1/ship');
      assert.equal(call.method, 'POST');
      assert.equal(call.body, '{}');
      assert.equal((await send({ choice: pickup })).status, 400);
    },
  );
});

Deno.test(
  'Unsplit Shopee orders are resent without a package number',
  async () => {
    const message =
      'Please don’t request with package_number for this unsplit order.';
    for (const status of [200, 400]) {
      await scenario(
        {
          provider: ({ body }) =>
            body.includes('package_number')
              ? Response.json(
                  {
                    error: 'logistics.ship_order_not_need_pacakge_number',
                    message,
                  },
                  { status },
                )
              : Response.json({ error: '', message: '' }),
        },
        async (send, calls) => {
          assert.equal((await send({ choice: pickup })).status, 200);
          const bodies = providerCalls(calls).map(({ body }) =>
            JSON.parse(body),
          );
          assert.equal(bodies.length, 2);
          assert.equal(bodies[1].order_sn, 'ORDER1');
          assert.equal('package_number' in bodies[1], false);
          assert.deepEqual(bodies[1].pickup, bodies[0].pickup);
          assert.equal(finished(calls).p_status, 'succeeded');
        },
      );
    }
  },
);

Deno.test('Nothing is sent when a check fails', async () => {
  const cases: [Partial<State>, number, string][] = [
    [{ role: 'seller' }, 403, 'forbidden'],
    [{ enabled: false }, 403, 'shipping_disabled'],
    [{ ready: false }, 409, 'not_ready'],
    [{ expired: true }, 409, 'token_refreshing'],
    [{ start: { code: 'already_requested' } }, 409, 'already_requested'],
  ];
  for (const [changes, status, code] of cases) {
    await scenario(changes, async (send, calls) => {
      const response = await send({ choice: pickup });
      assert.equal(response.status, status);
      assert.equal((await response.json()).code, code);
      assert.equal(providerCalls(calls).length, 0);
    });
  }
});

Deno.test('Rejections are retryable and timeouts are not', async () => {
  const cases: [State['provider'], string, unknown][] = [
    [
      () =>
        Response.json({
          error: 'logistics.error_param',
          message: 'Slot habis',
        }),
      'failed',
      { code: 'provider_rejected', detail: 'Slot habis' },
    ],
    [
      () => Response.json({ message: 'Slot habis' }, { status: 400 }),
      'failed',
      { code: 'provider_rejected', detail: 'Slot habis' },
    ],
    [
      () => new Response(null, { status: 503 }),
      'unknown',
      { code: 'uncertain', detail: null },
    ],
    [
      () => {
        throw new TypeError('network');
      },
      'unknown',
      { code: 'uncertain', detail: null },
    ],
  ];
  for (const [provider, status, body] of cases) {
    await scenario({ provider }, async (send, calls) => {
      assert.deepEqual(await (await send({ choice: pickup })).json(), body);
      assert.equal(finished(calls).p_status, status);
      assert.equal(providerCalls(calls).length, 1);
    });
  }
});
