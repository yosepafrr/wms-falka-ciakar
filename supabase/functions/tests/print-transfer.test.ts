import assert from 'node:assert/strict';
import { printTransfer } from '../print-transfer/handler.ts';

Deno.test(
  'Print transfer requires a warehouse role and returns encrypted bytes once',
  async () => {
    const config = {
      SUPABASE_URL: 'https://database.example.test',
      SUPABASE_SECRET_KEYS: '',
      SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
    };
    const previous = Object.keys(config).map(
      (name) => [name, Deno.env.get(name)] as const,
    );
    const original = globalThis.fetch;
    const id = crypto.randomUUID();
    const bytes = new Uint8Array(256 * 1024);
    crypto.getRandomValues(bytes.subarray(0, 65536));
    let payload: string | null = null;
    let role = 'guest';
    const upload = () =>
      printTransfer(
        new Request('https://example.test', {
          method: 'POST',
          headers: {
            'x-print-id': id,
            authorization: 'Bearer fixture',
            'content-type': 'application/octet-stream',
          },
          body: bytes,
        }),
      );
    const download = () =>
      printTransfer(
        new Request('https://example.test', {
          method: 'POST',
          headers: { 'x-print-id': id, 'x-print-action': 'take' },
        }),
      );
    try {
      for (const [key, value] of Object.entries(config))
        Deno.env.set(key, value);
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname.endsWith('/user')) return Response.json({ id });
        if (url.pathname.endsWith('/profiles')) return Response.json({ role });
        const body = await request.json();
        assert.equal(body.p_id, id);
        if (url.pathname.endsWith('/put_print_transfer')) {
          payload = body.p_payload;
          return new Response(null, { status: 204 });
        }
        assert.ok(url.pathname.endsWith('/take_print_transfer'));
        const result = payload;
        payload = null;
        return Response.json(result);
      };
      assert.equal((await upload()).status, 403);
      assert.equal((await download()).status, 404);
      role = 'warehouse_admin';
      assert.equal((await upload()).status, 204);
      const response = await download();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
      assert.equal((await download()).status, 404);
    } finally {
      globalThis.fetch = original;
      for (const [name, value] of previous) {
        if (value === undefined) Deno.env.delete(name);
        else Deno.env.set(name, value);
      }
    }
  },
);
