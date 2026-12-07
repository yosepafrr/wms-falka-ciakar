import { LosslessNumber, stringify } from 'npm:lossless-json@4.3.4';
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

function partnerId(): string {
  return z
    .string()
    .regex(/^\d{1,20}$/)
    .parse(requiredEnv('SHOPEE_PARTNER_ID'));
}

function numericId(value: string) {
  return new LosslessNumber(
    z
      .string()
      .regex(/^\d{1,20}$/)
      .parse(value),
  );
}

async function shopeeUrl(path: string, accessToken?: string, shopId?: string) {
  const environment = z
    .enum(['test', 'live'])
    .parse(Deno.env.get('SHOPEE_ENVIRONMENT') ?? 'test');
  const host =
    environment === 'test'
      ? 'https://openplatform.sandbox.test-stable.shopee.sg'
      : 'https://partner.shopeemobile.com';
  const id = partnerId();
  const time = String(Math.floor(Date.now() / 1000));
  const url = new URL(path, host);
  const signature = await signHex(
    requiredEnv('SHOPEE_PARTNER_KEY'),
    id + path + time + (accessToken ?? '') + (shopId ?? ''),
  );
  url.search = new URLSearchParams({
    partner_id: id,
    timestamp: time,
    sign: signature,
  }).toString();
  if (accessToken && shopId) {
    url.searchParams.set('access_token', accessToken);
    url.searchParams.set('shop_id', shopId);
  }
  return url;
}

const resultSchema = z.object({ error: z.string().nullish() });
const tokenResult = resultSchema.extend({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expire_in: z.number().int().positive(),
  shop_id: externalId.optional(),
});

async function exchangeTokens(
  path: string,
  shopId: string,
  params: Record<string, string>,
) {
  const payload = await fetchPayload(await shopeeUrl(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: stringify({
      ...params,
      partner_id: numericId(partnerId()),
      shop_id: numericId(shopId),
    }),
  });
  if (validated(resultSchema, payload).error)
    throw new SyncError('provider_rejected');
  const data = validated(tokenResult, payload);
  if (data.shop_id && data.shop_id !== shopId)
    throw new SyncError('invalid_provider_response');
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    accessExpiresAt: Math.floor(Date.now() / 1000) + data.expire_in,
  };
}

const orderResult = resultSchema.extend({
  response: z.object({
    order_list: z.array(
      z.object({
        order_sn: externalId,
        order_status: label,
        create_time: timestamp,
        update_time: timestamp,
        item_list: z.array(
          z.object({
            item_id: optionalExternalId,
            model_id: optionalExternalId,
            item_name: label,
            model_name: optionalLabel,
            model_sku: optionalLabel,
            item_sku: optionalLabel,
            model_quantity_purchased: z.number().int().positive(),
            image_info: z
              .object({ image_url: optionalImageUrl })
              .nullish()
              .catch(null),
          }),
        ),
      }),
    ),
  }),
});

export const shopee: Provider = {
  async authorizationUrl(state) {
    const url = await shopeeUrl('/api/v2/shop/auth_partner');
    const callback = new URL(requiredEnv('SHOPEE_AUTH_CALLBACK_URL'));
    callback.searchParams.set('state', state);
    url.searchParams.set('redirect', callback.href);
    return url.href;
  },
  async exchange(code, shopId) {
    if (!shopId || !/^\d{1,20}$/.test(shopId))
      throw new SyncError('invalid_provider_response');
    const tokens = await exchangeTokens('/api/v2/auth/token/get', shopId, {
      code,
    });
    return {
      accountId: shopId,
      tokens,
      shops: [
        {
          external_shop_id: shopId,
          display_name: `Shopee ${shopId}`,
          shop_cipher: null,
        },
      ],
    };
  },
  refresh(tokens, shopId) {
    return exchangeTokens('/api/v2/auth/access_token/get', shopId, {
      refresh_token: tokens.refreshToken,
    });
  },
  async getOrder({ shopId, orderId, accessToken }) {
    const url = await shopeeUrl(
      '/api/v2/order/get_order_detail',
      accessToken,
      shopId,
    );
    url.searchParams.set('order_sn_list', orderId);
    url.searchParams.set('response_optional_fields', 'item_list');
    const payload = await fetchPayload(url);
    if (validated(resultSchema, payload).error)
      throw new SyncError('provider_rejected');
    const order = validated(orderResult, payload).response.order_list.find(
      (entry) => entry.order_sn === orderId,
    );
    if (!order) throw new SyncError('order_not_ready');
    return {
      status: order.order_status,
      orderedAt: order.create_time,
      updatedAt: order.update_time,
      items: order.item_list.map((item) => ({
        product: item.item_name,
        variant: item.model_name,
        sku: item.model_sku ?? item.item_sku,
        quantity: item.model_quantity_purchased,
        productId: item.item_id,
        variantId: item.model_id,
        imageUrl: item.image_info?.image_url ?? null,
      })),
    };
  },
};
