import { platformSchema } from '../_shared/marketplace/contracts.ts';
import { marketplaceDatabase, rpc } from '../_shared/marketplace/database.ts';
import {
  sealTokens,
  sha256,
  validInternalSecret,
} from '../_shared/marketplace/security.ts';
import { providers } from '../_shared/marketplace/worker.ts';

const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

export async function marketplaceAuthorization(
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const platform = platformSchema.safeParse(url.pathname.split('/').at(-1));
  if (!platform.success)
    return new Response('Platform tidak dikenal.', { status: 404, headers });

  const provider = providers[platform.data];
  try {
    if (request.method === 'POST') {
      if (!(await validInternalSecret(request, 'MARKETPLACE_OWNER_SECRET'))) {
        return new Response(null, { status: 401, headers });
      }
      const state = crypto.randomUUID();
      const link = await provider.authorizationUrl(state);
      await rpc(marketplaceDatabase(), 'start_marketplace_authorization', {
        p_platform: platform.data,
        p_state_hash: await sha256(state),
      });
      return Response.json({ authorizationUrl: link }, { headers });
    }

    if (request.method !== 'GET')
      return new Response(null, {
        status: 405,
        headers: { ...headers, allow: 'GET, POST' },
      });

    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (
      !code ||
      code.length > 1024 ||
      !state ||
      !/^[0-9a-f-]{36}$/i.test(state)
    ) {
      return new Response('Permintaan otorisasi tidak lengkap.', {
        status: 400,
        headers,
      });
    }
    const database = marketplaceDatabase();
    const consumed = await rpc(database, 'consume_marketplace_authorization', {
      p_platform: platform.data,
      p_state_hash: await sha256(state),
    });
    if (consumed !== true) {
      return new Response(
        'Tautan otorisasi sudah digunakan atau kedaluwarsa.',
        { status: 400, headers },
      );
    }

    const connection = await provider.exchange(
      code,
      url.searchParams.get('shop_id'),
    );
    await rpc(database, 'connect_marketplace_stores', {
      p_platform: platform.data,
      p_external_account_id: connection.accountId,
      p_encrypted_tokens: await sealTokens(
        connection.tokens,
        `${platform.data}:${connection.accountId}`,
      ),
      p_shops: connection.shops,
    });
    return new Response(
      'Toko berhasil dihubungkan. Halaman ini dapat ditutup.',
      { headers },
    );
  } catch {
    console.error('Marketplace authorization failed.', {
      platform: platform.data,
    });
    return new Response('Otorisasi toko gagal. Hubungi pengelola aplikasi.', {
      status: 502,
      headers,
    });
  }
}
