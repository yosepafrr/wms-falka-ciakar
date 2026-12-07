import { z } from 'npm:zod@4.6.7';
import {
  externalId,
  fetchPayload,
  label,
  optionalExternalId,
  optionalImageUrl,
  optionalLabel,
  type Provider,
  SyncError,
  timestamp,
  validated,
} from './contracts.ts';
import { requiredEnv, signHex } from './security.ts';

async function tiktokUrl(path: string, params: Record<string, string> = {}) {
  const secret = requiredEnv('TIKTOK_APP_SECRET');
  const url = new URL(path, 'https://open-api.tiktokglobalshop.com');
  const query = new URLSearchParams({
    ...params,
    app_key: requiredEnv('TIKTOK_APP_KEY'),
    timestamp: String(Math.floor(Date.now() / 1000)),
  });
  query.sort();
  const signed =
    path + Array.from(query, ([key, value]) => key + value).join('');
  query.set('sign', await signHex(secret, secret + signed + secret));
  url.search = query.toString();
  return url;
}

const resultSchema = z.object({ code: z.number().int() });
const tokenResult = resultSchema.extend({
  data: z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1),
    access_token_expire_in: z.number().int().positive(),
    open_id: z.string().min(1),
    user_type: z.literal(0),
    granted_scopes: z.array(z.string()),
  }),
});

async function exchangeTokens(
  path: '/api/v2/token/get' | '/api/v2/token/refresh',
  params: Record<string, string>,
) {
  const url = new URL(path, 'https://auth.tiktok-shops.com');
  url.search = new URLSearchParams({
    ...params,
    app_key: requiredEnv('TIKTOK_APP_KEY'),
    app_secret: requiredEnv('TIKTOK_APP_SECRET'),
  }).toString();
  const payload = await fetchPayload(url);
  if (validated(resultSchema, payload).code !== 0)
    throw new SyncError('provider_rejected');
  const data = validated(tokenResult, payload).data;
  if (
    !['seller.order.info', 'seller.authorization.info'].every((scope) =>
      data.granted_scopes.includes(scope),
    )
  ) {
    throw new SyncError('provider_rejected');
  }
  return {
    accountId: data.open_id,
    tokens: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      accessExpiresAt: data.access_token_expire_in,
    },
  };
}

const shopResult = resultSchema.extend({
  data: z.object({
    shops: z
      .array(
        z.object({ id: externalId, name: label, cipher: z.string().min(1) }),
      )
      .min(1),
  }),
});

const orderResult = resultSchema.extend({
  data: z.object({
    orders: z.array(
      z.object({
        id: externalId,
        status: label,
        create_time: timestamp,
        update_time: timestamp,
        line_items: z.array(
          z.object({
            product_id: optionalExternalId,
            sku_id: optionalExternalId,
            product_name: label,
            sku_name: optionalLabel,
            seller_sku: optionalLabel,
            sku_image: optionalImageUrl,
          }),
        ),
      }),
    ),
  }),
});

export const tiktok: Provider = {
  authorizationUrl(state) {
    const url = new URL(requiredEnv('TIKTOK_AUTHORIZATION_URL'));
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !url.searchParams.has('service_id')
    ) {
      throw new Error(
        'TikTok authorization URL must match the Partner Center link.',
      );
    }
    url.searchParams.set('state', state);
    return Promise.resolve(url.href);
  },
  async exchange(code) {
    const connection = await exchangeTokens('/api/v2/token/get', {
      auth_code: code,
      grant_type: 'authorized_code',
    });
    const url = await tiktokUrl('/authorization/202309/shops');
    const payload = await fetchPayload(url, {
      headers: { 'x-tts-access-token': connection.tokens.accessToken },
    });
    if (validated(resultSchema, payload).code !== 0)
      throw new SyncError('provider_rejected');
    return {
      ...connection,
      shops: validated(shopResult, payload).data.shops.map((shop) => ({
        external_shop_id: shop.id,
        display_name: shop.name,
        shop_cipher: shop.cipher,
      })),
    };
  },
  async refresh(tokens, _shopId, accountId) {
    const result = await exchangeTokens('/api/v2/token/refresh', {
      refresh_token: tokens.refreshToken,
      grant_type: 'refresh_token',
    });
    if (result.accountId !== accountId)
      throw new SyncError('invalid_provider_response');
    return result.tokens;
  },
  async getOrder({ shopCipher, orderId, accessToken }) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const url = await tiktokUrl('/order/202309/orders', {
      shop_cipher: shopCipher,
      ids: orderId,
    });
    const payload = await fetchPayload(url, {
      headers: { 'x-tts-access-token': accessToken },
    });
    if (validated(resultSchema, payload).code !== 0)
      throw new SyncError('provider_rejected');
    const order = validated(orderResult, payload).data.orders.find(
      (entry) => entry.id === orderId,
    );
    if (!order) throw new SyncError('order_not_ready');
    return {
      status: order.status,
      orderedAt: order.create_time,
      updatedAt: order.update_time,
      // TikTok mengirim satu entri line_items untuk setiap unit pesanan.
      items: order.line_items.map((item) => ({
        product: item.product_name,
        variant: item.sku_name,
        sku: item.seller_sku,
        quantity: 1,
        productId: item.product_id,
        variantId: item.sku_id,
        imageUrl: item.sku_image,
      })),
    };
  },
};
