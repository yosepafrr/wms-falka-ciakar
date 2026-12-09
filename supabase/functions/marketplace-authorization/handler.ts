import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.0/cors';
import { platformSchema } from '../_shared/marketplace/contracts.ts';
import { marketplaceDatabase, rpc } from '../_shared/marketplace/database.ts';
import {
  sealTokens,
  sha256,
  validInternalSecret,
} from '../_shared/marketplace/security.ts';
import { providers } from '../_shared/marketplace/worker.ts';

const headers = {
  ...corsHeaders,
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

function marketplaceReturnUrl(): string | null {
  const appUrl = Deno.env.get('MARKETPLACE_APP_URL')?.trim();
  if (!appUrl || !URL.canParse(appUrl)) return null;

  const url = new URL(appUrl);
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(
    url.hostname,
  );
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost)) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    return null;

  return new URL('/marketplace-stores', url.origin).href;
}

async function storeAuthorizationAccess(
  request: Request,
  database: ReturnType<typeof marketplaceDatabase>,
): Promise<200 | 401 | 403> {
  if (request.headers.has('x-wms-secret')) {
    return (await validInternalSecret(request, 'MARKETPLACE_OWNER_SECRET'))
      ? 200
      : 401;
  }

  const [, token] =
    /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];
  if (!token) return 401;
  const {
    data: { user },
    error: authError,
  } = await database.auth.getUser(token);
  if (authError && (!authError.status || authError.status >= 500)) {
    throw new Error('Marketplace authorization session check failed.');
  }
  if (authError || !user) return 401;

  const { data: profile, error } = await database
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error('Marketplace authorization profile check failed.');
  return profile?.role === 'owner' || profile?.role === 'super_admin'
    ? 200
    : 403;
}

export async function marketplaceAuthorization(
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const platform = platformSchema.safeParse(url.pathname.split('/').at(-1));
  if (!platform.success)
    return new Response('Platform tidak dikenal.', { status: 404, headers });
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  const provider = providers[platform.data];
  try {
    if (request.method === 'POST') {
      if (
        !request.headers.has('authorization') &&
        !request.headers.has('x-wms-secret')
      )
        return new Response(null, { status: 401, headers });
      const database = marketplaceDatabase();
      const access = await storeAuthorizationAccess(request, database);
      if (access !== 200)
        return new Response(null, { status: access, headers });
      const state = crypto.randomUUID();
      const link = await provider.authorizationUrl(state);
      await rpc(database, 'start_marketplace_authorization', {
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
    const returnUrl = marketplaceReturnUrl();
    if (returnUrl) {
      return new Response(null, {
        status: 303,
        headers: { ...headers, location: returnUrl },
      });
    }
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
