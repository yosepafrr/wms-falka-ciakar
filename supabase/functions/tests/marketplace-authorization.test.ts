import assert from 'node:assert/strict';
import { marketplaceAuthorization } from '../marketplace-authorization/handler.ts';
import { sha256 } from '../_shared/marketplace/security.ts';

Deno.test(
  'Store authorization requires a verified owner or super admin session',
  async () => {
    const config = {
      SUPABASE_URL: 'https://supabase.example.invalid',
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'fixture-backend-key' }),
      SHOPEE_ENVIRONMENT: 'test',
      SHOPEE_PARTNER_ID: '999999',
      SHOPEE_PARTNER_KEY: 'fixture-shopee-api-key',
      SHOPEE_AUTH_CALLBACK_URL:
        'https://supabase.example.invalid/functions/v1/marketplace-authorization/shopee',
      TIKTOK_AUTHORIZATION_URL:
        'https://services.tiktokshop.com/open/authorize?service_id=fixture',
      MARKETPLACE_APP_URL: 'http://localhost:5173',
      MARKETPLACE_TOKEN_KEY: btoa('01234567890123456789012345678901'),
    };
    const previous = Object.keys(config).map(
      (key) => [key, Deno.env.get(key)] as const,
    );
    const originalFetch = globalThis.fetch;
    const userId = '205ae121-0754-4778-904e-9c66895d1a45';
    const started: string[] = [];
    const states = new Set<string>();
    let savedStores = 0;
    let role: 'guest' | 'warehouse_admin' | 'owner' | 'super_admin' | null =
      null;

    function call(platform: 'shopee' | 'tiktok', token?: string) {
      return marketplaceAuthorization(
        new Request(
          `${config.SUPABASE_URL}/functions/v1/marketplace-authorization/${platform}`,
          {
            method: 'POST',
            headers: token ? { authorization: `Bearer ${token}` } : undefined,
          },
        ),
      );
    }

    try {
      for (const [name, value] of Object.entries(config))
        Deno.env.set(name, value);
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (
          url.origin === 'https://openplatform.sandbox.test-stable.shopee.sg'
        ) {
          assert.equal(url.pathname, '/api/v2/auth/token/get');
          return Response.json({
            access_token: 'fixture-token',
            refresh_token: 'fixture-refresh',
            expire_in: 3600,
          });
        }
        assert.equal(url.origin, config.SUPABASE_URL);
        switch (url.pathname) {
          case '/auth/v1/user':
            return request.headers.get('authorization') ===
              'Bearer fixture-user-session'
              ? Response.json({ id: userId })
              : Response.json({ message: 'Invalid session.' }, { status: 401 });
          case '/rest/v1/profiles':
            assert.equal(url.searchParams.get('id'), `eq.${userId}`);
            return Response.json(role ? [{ role }] : []);
          case '/rest/v1/rpc/start_marketplace_authorization': {
            const args = await request.json();
            assert.match(args.p_state_hash, /^[0-9a-f]{64}$/);
            started.push(args.p_platform);
            states.add(args.p_state_hash);
            return new Response(null, { status: 204 });
          }
          case '/rest/v1/rpc/consume_marketplace_authorization': {
            const args = await request.json();
            return Response.json(states.delete(args.p_state_hash));
          }
          case '/rest/v1/rpc/connect_marketplace_stores': {
            const args = await request.json();
            assert.equal(args.p_platform, 'shopee');
            assert.equal(args.p_shops[0].external_shop_id, '123');
            savedStores++;
            return new Response(null, { status: 204 });
          }
          default:
            throw new Error('Unexpected test request.');
        }
      };

      const preflight = await marketplaceAuthorization(
        new Request(config.SHOPEE_AUTH_CALLBACK_URL, { method: 'OPTIONS' }),
      );
      assert.equal(preflight.status, 204);
      assert.match(
        preflight.headers.get('access-control-allow-headers') ?? '',
        /authorization/i,
      );
      assert.equal((await call('shopee')).status, 401);
      assert.equal((await call('shopee', 'invalid-session')).status, 401);
      assert.equal((await call('shopee', 'fixture-user-session')).status, 403);
      role = 'guest';
      assert.equal((await call('shopee', 'fixture-user-session')).status, 403);
      role = 'warehouse_admin';
      assert.equal((await call('shopee', 'fixture-user-session')).status, 403);
      assert.deepEqual(started, []);

      for (const platform of ['shopee', 'tiktok'] as const) {
        role = platform === 'shopee' ? 'owner' : 'super_admin';
        const response = await call(platform, 'fixture-user-session');
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const { authorizationUrl } = await response.json();
        const link = new URL(authorizationUrl);
        if (platform === 'shopee') {
          assert.equal(
            link.origin,
            'https://openplatform.sandbox.test-stable.shopee.sg',
          );
          const redirect = new URL(link.searchParams.get('redirect') ?? '');
          const state = redirect.searchParams.get('state');
          assert.ok(state && states.has(await sha256(state)));
          redirect.searchParams.set('code', 'fixture-code');
          redirect.searchParams.set('shop_id', '123');
          redirect.searchParams.set(
            'return_to',
            'https://untrusted.example.invalid',
          );
          const callback = await marketplaceAuthorization(
            new Request(redirect),
          );
          assert.equal(savedStores, 1);
          assert.equal(callback.status, 303);
          assert.equal(
            callback.headers.get('location'),
            'http://localhost:5173/marketplace-stores',
          );
          assert.equal(callback.headers.get('cache-control'), 'no-store');
          assert.equal(
            (await marketplaceAuthorization(new Request(redirect))).status,
            400,
          );
        } else {
          assert.match(
            link.searchParams.get('state') ?? '',
            /^[0-9a-f-]{36}$/i,
          );
        }
      }
      assert.deepEqual(started, ['shopee', 'tiktok']);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [name, value] of previous) {
        if (value === undefined) Deno.env.delete(name);
        else Deno.env.set(name, value);
      }
    }
  },
);
