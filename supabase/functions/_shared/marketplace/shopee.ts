import { LosslessNumber, stringify } from 'npm:lossless-json@4.3.4';
import { z } from 'npm:zod@4.6.7';
import {
  catalogPrice,
  type CatalogProvider,
  type CatalogVariant,
  externalId,
  type OrderListProvider,
  fetchPayload,
  label,
  optionalExternalId,
  optionalImageUrl,
  optionalLabel,
  type Provider,
  SyncError,
  timestamp,
  unixSeconds,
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
  if (validated(resultSchema, payload).error) {
    throw new SyncError('provider_rejected');
  }
  const data = validated(tokenResult, payload);
  if (data.shop_id && data.shop_id !== shopId) {
    throw new SyncError('invalid_provider_response');
  }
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

const orderListResult = z.object({
  order_list: z.array(z.object({ order_sn: externalId })).default([]),
  more: z.boolean(),
  next_cursor: z.string().max(2048).nullish(),
});

const catalogStatuses = ['NORMAL', 'UNLIST', 'BANNED', 'REVIEWING'] as const;
const catalogCursor = z.tuple([
  z
    .number()
    .int()
    .min(0)
    .max(catalogStatuses.length - 1),
  z.number().int().nonnegative(),
]);
const catalogListResult = z.object({
  item: z.array(z.object({ item_id: externalId })).default([]),
  has_next_page: z.boolean(),
  next_offset: z.number().int().nonnegative().optional(),
});
const priceInfo = z
  .array(
    z.object({
      current_price: catalogPrice,
      original_price: catalogPrice,
      currency: optionalLabel,
    }),
  )
  .nullish();
const stockInfo = z
  .object({
    summary_info: z
      .object({
        total_available_stock: z.number().int().nonnegative().nullish(),
      })
      .nullish(),
  })
  .nullish();
const catalogItem = z.object({
  item_id: externalId,
  item_name: label,
  item_sku: optionalLabel,
  item_status: optionalLabel,
  category_id: optionalExternalId,
  description: z.string().max(100_000).nullish().catch(null),
  description_info: z
    .object({
      extended_description: z
        .object({
          field_list: z
            .array(z.object({ text: z.string().optional() }))
            .optional(),
        })
        .optional(),
    })
    .nullish(),
  image: z.object({ image_url_list: z.array(optionalImageUrl) }).nullish(),
  has_model: z.boolean(),
  price_info: priceInfo,
  stock_info_v2: stockInfo,
});
const catalogModels = z.object({
  tier_variation: z
    .array(
      z.object({
        option_list: z.array(
          z.object({
            option: label,
            image: z.object({ image_url: optionalImageUrl }).nullish(),
          }),
        ),
      }),
    )
    .nullish(),
  model: z.array(
    z.object({
      model_id: externalId,
      model_sku: optionalLabel,
      tier_index: z.array(z.number().int().nonnegative()).default([]),
      price_info: priceInfo,
      stock_info_v2: stockInfo,
    }),
  ),
});

async function productResponse(url: URL) {
  const payload = await fetchPayload(url);
  if (validated(resultSchema, payload).error) {
    throw new SyncError('provider_rejected');
  }
  return validated(z.object({ response: z.unknown() }), payload).response;
}

export async function getShopeeShopName({
  shopId,
  accessToken,
}: {
  shopId: string;
  accessToken: string;
}) {
  const url = await shopeeUrl(
    '/api/v2/shop/get_shop_info',
    accessToken,
    shopId,
  );
  const payload = await fetchPayload(url);
  const info = validated(
    resultSchema.extend({
      shop_name: label.optional(),
      response: z.unknown().optional(),
    }),
    payload,
  );
  if (info.error) throw new SyncError('provider_rejected');
  return (
    info.shop_name ??
    validated(z.object({ shop_name: label }), info.response).shop_name
  );
}

export const shopee: Provider & CatalogProvider & OrderListProvider = {
  async authorizationUrl(state) {
    const url = await shopeeUrl('/api/v2/shop/auth_partner');
    const callback = new URL(requiredEnv('SHOPEE_AUTH_CALLBACK_URL'));
    callback.searchParams.set('state', state);
    url.searchParams.set('redirect', callback.href);
    return url.href;
  },
  async exchange(code, shopId) {
    if (!shopId || !/^\d{1,20}$/.test(shopId)) {
      throw new SyncError('invalid_provider_response');
    }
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
  async listProducts({ shopId, accessToken }, cursor) {
    const [statusIndex, offset] = cursor
      ? validated(catalogCursor, JSON.parse(cursor))
      : [0, 0];
    const url = await shopeeUrl(
      '/api/v2/product/get_item_list',
      accessToken,
      shopId,
    );
    url.searchParams.set('item_status', catalogStatuses[statusIndex]);
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('page_size', '100');
    const page = validated(catalogListResult, await productResponse(url));
    if (
      page.has_next_page &&
      (page.next_offset === undefined || page.next_offset <= offset)
    ) {
      throw new SyncError('invalid_provider_response');
    }
    const nextCursor = page.has_next_page
      ? JSON.stringify([statusIndex, page.next_offset])
      : statusIndex + 1 < catalogStatuses.length
        ? JSON.stringify([statusIndex + 1, 0])
        : null;
    return { ids: page.item.map(({ item_id }) => item_id), nextCursor };
  },
  async getProduct({ shopId, accessToken }, id) {
    const url = await shopeeUrl(
      '/api/v2/product/get_item_base_info',
      accessToken,
      shopId,
    );
    url.searchParams.set('item_id_list', id);
    const { item_list } = validated(
      z.object({ item_list: z.array(catalogItem) }),
      await productResponse(url),
    );
    const item = item_list.find(({ item_id }) => item_id === id);
    if (!item) throw new SyncError('invalid_provider_response');

    const images = (item.image?.image_url_list ?? []).filter(
      (image): image is string => image !== null,
    );
    const price = item.price_info?.[0];
    const description =
      item.description ||
      item.description_info?.extended_description?.field_list
        ?.map(({ text }) => text)
        .filter(Boolean)
        .join('\n');
    const variants: CatalogVariant[] = [
      {
        id: '0',
        name: null,
        sku: item.item_sku,
        imageUrl: images[0] ?? null,
        price: price?.current_price ?? price?.original_price ?? null,
        currency: price?.currency ?? null,
        stock: item.stock_info_v2?.summary_info?.total_available_stock ?? null,
      },
    ];
    if (item.has_model) {
      const modelUrl = await shopeeUrl(
        '/api/v2/product/get_model_list',
        accessToken,
        shopId,
      );
      modelUrl.searchParams.set('item_id', id);
      const models = validated(catalogModels, await productResponse(modelUrl));
      variants.splice(
        0,
        variants.length,
        ...models.model.map((model) => {
          const options = model.tier_index.map(
            (index, tier) => models.tier_variation?.[tier]?.option_list[index],
          );
          const modelPrice = model.price_info?.[0];
          return {
            id: model.model_id,
            name:
              options
                .map((option) => option?.option)
                .filter(Boolean)
                .join(' / ') || null,
            sku: model.model_sku,
            imageUrl:
              options.find((option) => option?.image?.image_url)?.image
                ?.image_url ?? null,
            price:
              modelPrice?.current_price ?? modelPrice?.original_price ?? null,
            currency: modelPrice?.currency ?? null,
            stock:
              model.stock_info_v2?.summary_info?.total_available_stock ?? null,
          };
        }),
      );
    }
    return {
      display_name: item.item_name,
      description: description || null,
      category: item.category_id,
      source_status: item.item_status,
      images,
      variants,
    };
  },
  async listOrders({ shopId, accessToken }, window, cursor) {
    const url = await shopeeUrl(
      '/api/v2/order/get_order_list',
      accessToken,
      shopId,
    );
    url.searchParams.set('time_range_field', 'update_time');
    url.searchParams.set('time_from', unixSeconds(window.from));
    url.searchParams.set('time_to', unixSeconds(window.to));
    url.searchParams.set('page_size', '100');
    url.searchParams.set('cursor', cursor ?? '');
    const page = validated(orderListResult, await productResponse(url));
    if (page.more && !page.next_cursor) {
      throw new SyncError('invalid_provider_response');
    }
    return {
      ids: page.order_list.map(({ order_sn }) => order_sn),
      nextCursor: page.more ? (page.next_cursor ?? null) : null,
    };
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
    if (validated(resultSchema, payload).error) {
      throw new SyncError('provider_rejected');
    }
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
