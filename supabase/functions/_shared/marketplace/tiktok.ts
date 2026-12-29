import { z } from 'npm:zod@4.6.7';
import {
  buyerMessage,
  catalogPrice,
  type CatalogProvider,
  externalId,
  fetchPayload,
  fetchPdf,
  label,
  type LabelProvider,
  lenientLabel,
  type MarketplaceReturn,
  optionalExternalId,
  optionalImageUrl,
  optionalLabel,
  optionalTimestamp,
  type Order,
  type OrderListProvider,
  type OrderPackage,
  type Provider,
  providerMessage,
  type ReturnProvider,
  type ShipmentProvider,
  SyncError,
  timestamp,
  unixSeconds,
  validated,
} from './contracts.ts';
import { requiredEnv, signHex } from './security.ts';

async function tiktokUrl(
  path: string,
  params: Record<string, string> = {},
  body = '',
) {
  const secret = requiredEnv('TIKTOK_APP_SECRET');
  const url = new URL(path, 'https://open-api.tiktokglobalshop.com');
  const query = new URLSearchParams({
    ...params,
    app_key: requiredEnv('TIKTOK_APP_KEY'),
    timestamp: String(Math.floor(Date.now() / 1000)),
  });
  query.sort();
  const signed =
    path + Array.from(query, ([key, value]) => key + value).join('') + body;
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
  if (validated(resultSchema, payload).code !== 0) {
    throw new SyncError('provider_rejected');
  }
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
      z
        .object({
          id: externalId,
          status: label,
          create_time: timestamp,
          update_time: timestamp,
          rts_sla_time: optionalTimestamp,
          cancel_order_sla_time: optionalTimestamp,
          is_buyer_request_cancel: z.boolean().nullish().catch(null),
          buyer_message: buyerMessage,
          delivery_option_name: lenientLabel,
          shipping_provider: lenientLabel,
          tracking_number: lenientLabel,
          packages: z
            .array(z.object({ id: externalId }))
            .nullish()
            .catch(null),
          line_items: z.array(
            z.object({
              package_id: optionalExternalId,
              tracking_number: lenientLabel,
              shipping_provider_name: lenientLabel,
              product_id: optionalExternalId,
              sku_id: optionalExternalId,
              product_name: label,
              sku_name: optionalLabel,
              seller_sku: optionalLabel,
              sku_image: optionalImageUrl,
            }),
          ),
        })
        .nullable()
        .catch(null),
    ),
  }),
});

const returnListResult = z.object({
  return_orders: z
    .array(
      z.object({
        return_id: externalId,
        order_id: externalId,
        return_type: label,
        return_status: label,
        create_time: timestamp,
        update_time: timestamp,
        return_reason_text: lenientLabel,
        return_tracking_number: lenientLabel,
        return_provider_name: lenientLabel,
        can_buyer_keep_item: z.boolean().nullish().catch(null),
        seller_next_action_response: z
          .array(z.object({ deadline: optionalTimestamp }))
          .nullish()
          .catch(null),
        return_line_items: z
          .array(
            z.object({
              product_name: lenientLabel,
              sku_name: lenientLabel,
              seller_sku: lenientLabel,
            }),
          )
          .nullish()
          .transform((value) => value ?? []),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
  next_page_token: z.string().max(2048).nullish(),
});

/** TikTok mengirim satu entri untuk setiap unit, seperti pada pesanan. */
function returnItems(
  lines: {
    product_name: string | null;
    sku_name: string | null;
    seller_sku: string | null;
  }[],
) {
  const items = new Map<string, MarketplaceReturn['items'][number]>();
  for (const line of lines) {
    const key = JSON.stringify([
      line.seller_sku,
      line.product_name,
      line.sku_name,
    ]);
    const item = items.get(key);
    if (item) item.quantity++;
    else
      items.set(key, {
        product: line.product_name,
        variant: line.sku_name,
        sku: line.seller_sku,
        quantity: 1,
      });
  }
  return [...items.values()];
}

const productResult = z.object({
  id: externalId,
  title: label,
  status: optionalLabel,
  description: z.string().max(100_000).nullish().catch(null),
  category_chains: z
    .array(z.object({ local_name: optionalLabel, id: optionalExternalId }))
    .nullish(),
  main_images: z
    .array(z.object({ urls: z.array(optionalImageUrl).default([]) }))
    .nullish(),
  skus: z.array(
    z.object({
      id: externalId,
      seller_sku: optionalLabel,
      sales_attributes: z
        .array(
          z.object({
            value_name: optionalLabel,
            sku_img: z
              .object({ urls: z.array(optionalImageUrl).default([]) })
              .nullish(),
          }),
        )
        .nullish(),
      price: z
        .object({
          sale_price: catalogPrice,
          tax_exclusive_price: catalogPrice,
          currency: optionalLabel,
        })
        .nullish(),
      inventory: z
        .array(z.object({ quantity: z.number().int().nonnegative() }))
        .nullish(),
    }),
  ),
});

async function catalogResponse(url: URL, accessToken: string, body?: string) {
  const response = await fetchPayload(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'x-tts-access-token': accessToken,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body,
  });
  if (validated(resultSchema, response).code !== 0) {
    throw new SyncError('provider_rejected', providerMessage(response));
  }
  return validated(z.object({ data: z.unknown() }), response).data;
}

type TikTokOrder = NonNullable<
  z.infer<typeof orderResult>['data']['orders'][number]
>;

function orderPackages(order: TikTokOrder): OrderPackage[] {
  const ids = new Set([
    ...(order.packages ?? []).map(({ id }) => id),
    ...order.line_items.flatMap(({ package_id }) => package_id ?? []),
  ]);
  return Array.from(ids, (id) => {
    const item = order.line_items.find((entry) => entry.package_id === id);
    return {
      id,
      // Resi tingkat pesanan hanya dipakai jika paketnya satu.
      trackingNumber:
        item?.tracking_number ??
        (ids.size === 1 ? order.tracking_number : null),
      carrier: item?.shipping_provider_name ?? order.shipping_provider,
    };
  });
}

export const tiktok: Provider &
  CatalogProvider &
  OrderListProvider &
  LabelProvider &
  ReturnProvider &
  ShipmentProvider = {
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
    if (validated(resultSchema, payload).code !== 0) {
      throw new SyncError('provider_rejected');
    }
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
    if (result.accountId !== accountId) {
      throw new SyncError('invalid_provider_response');
    }
    return result.tokens;
  },
  async listProducts({ shopCipher, accessToken }, cursor) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const body = JSON.stringify({ status: 'ALL' });
    const url = await tiktokUrl(
      '/product/202309/products/search',
      {
        shop_cipher: shopCipher,
        page_size: '100',
        ...(cursor ? { page_token: cursor } : {}),
      },
      body,
    );
    const page = validated(
      z.object({
        products: z.array(z.object({ id: externalId })).default([]),
        next_page_token: z.string().max(2048).nullish(),
      }),
      await catalogResponse(url, accessToken, body),
    );
    return {
      ids: page.products.map(({ id }) => id),
      nextCursor: page.next_page_token || null,
    };
  },
  async getProduct({ shopCipher, accessToken }, id) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const url = await tiktokUrl(
      '/product/202309/products/' + encodeURIComponent(id),
      { shop_cipher: shopCipher },
    );
    const product = validated(
      productResult,
      await catalogResponse(url, accessToken),
    );
    if (product.id !== id) throw new SyncError('invalid_provider_response');
    const categories = product.category_chains
      ?.map((entry) => entry.local_name ?? entry.id)
      .filter(Boolean);
    return {
      display_name: product.title,
      description: product.description || null,
      source_status: product.status,
      category: categories?.join(' / ') || null,
      images: (product.main_images ?? []).flatMap((image) => {
        const url = image.urls.find(Boolean);
        return url ? [url] : [];
      }),
      variants: product.skus.map((sku) => ({
        id: sku.id,
        name:
          sku.sales_attributes
            ?.map((attribute) => attribute.value_name)
            .filter(Boolean)
            .join(' / ') || null,
        sku: sku.seller_sku,
        imageUrl:
          sku.sales_attributes
            ?.flatMap((attribute) => attribute.sku_img?.urls ?? [])
            .find(Boolean) ?? null,
        price: sku.price?.sale_price ?? sku.price?.tax_exclusive_price ?? null,
        currency: sku.price?.currency ?? null,
        stock: sku.inventory?.length
          ? sku.inventory.reduce((sum, item) => sum + item.quantity, 0)
          : null,
      })),
    };
  },
  async listOrders({ shopCipher, accessToken }, window, cursor) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const body = JSON.stringify({
      update_time_ge: Number(unixSeconds(window.from)),
      update_time_lt: Number(unixSeconds(window.to)),
    });
    const url = await tiktokUrl(
      '/order/202309/orders/search',
      {
        shop_cipher: shopCipher,
        page_size: '100',
        ...(cursor ? { page_token: cursor } : {}),
      },
      body,
    );
    const page = validated(
      z.object({
        orders: z.array(z.object({ id: externalId })).default([]),
        next_page_token: z.string().max(2048).nullish(),
      }),
      await catalogResponse(url, accessToken, body),
    );
    return {
      ids: page.orders.map(({ id }) => id),
      nextCursor: page.next_page_token || null,
    };
  },
  async listReturns({ shopCipher, accessToken }, window, cursor) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const body = JSON.stringify({
      update_time_ge: Number(unixSeconds(window.from)),
      update_time_lt: Number(unixSeconds(window.to)),
    });
    const url = await tiktokUrl(
      '/return_refund/202309/returns/search',
      {
        shop_cipher: shopCipher,
        page_size: '50',
        ...(cursor ? { page_token: cursor } : {}),
      },
      body,
    );
    const page = validated(
      returnListResult,
      (await catalogResponse(url, accessToken, body)) ?? {},
    );
    return {
      returns: page.return_orders.map((entry) => ({
        id: entry.return_id,
        orderId: entry.order_id,
        status: entry.return_status,
        needsGoods:
          entry.return_type !== 'REFUND' && !entry.can_buyer_keep_item,
        withCourier: false,
        viaMarketplace: false,
        trackingNumber: entry.return_tracking_number,
        carrier: entry.return_provider_name,
        reason: entry.return_reason_text,
        items: returnItems(entry.return_line_items),
        requestedAt: entry.create_time,
        updatedAt: entry.update_time,
        respondBy:
          (entry.seller_next_action_response ?? [])
            .flatMap(({ deadline }) => deadline ?? [])
            .sort()[0] ?? null,
      })),
      nextCursor: page.next_page_token || null,
    };
  },
  async getOrder(request) {
    const orders = await tiktok.getOrders(request, [request.orderId]);
    const order = orders.get(request.orderId);
    if (!order) throw new SyncError('order_not_ready');
    return order;
  },
  async getOrders({ shopCipher, accessToken }, orderIds) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const url = await tiktokUrl('/order/202309/orders', {
      shop_cipher: shopCipher,
      ids: orderIds.join(','),
    });
    const payload = await fetchPayload(url, {
      headers: { 'x-tts-access-token': accessToken },
    });
    if (validated(resultSchema, payload).code !== 0) {
      throw new SyncError('provider_rejected');
    }
    const orders = new Map<string, Order>();
    const requested = new Set(orderIds);
    for (const order of validated(orderResult, payload).data.orders) {
      if (!order) continue;
      const orderId = order.id;
      if (!requested.has(orderId)) continue;
      const result: Order = {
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
        shipping: {
          shipBy: order.rts_sla_time,
          cancelBy: order.cancel_order_sla_time,
          cancelRequested: order.is_buyer_request_cancel ?? false,
          buyerMessage: order.buyer_message,
          shippingService: order.delivery_option_name,
          shippingCarrier: order.shipping_provider,
          packages: orderPackages(order),
        },
      };
      orders.set(orderId, result);
    }
    return orders;
  },
  async getShipmentOptions() {
    // Di Indonesia, cara serah barang diatur per gudang di Seller Center.
    return [
      {
        method: 'default',
        address: null,
        date: null,
        time: null,
        recommended: true,
      },
    ];
  },
  async arrangeShipment({ shopCipher, accessToken, packageId }) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const body = '{}';
    const url = await tiktokUrl(
      `/fulfillment/202309/packages/${encodeURIComponent(packageId)}/ship`,
      { shop_cipher: shopCipher },
      body,
    );
    await catalogResponse(url, accessToken, body);
  },
  async getLabel({ shopCipher, accessToken, packageId }) {
    if (!shopCipher) throw new SyncError('invalid_provider_response');
    const url = await tiktokUrl(
      `/fulfillment/202309/packages/${encodeURIComponent(packageId)}/shipping_documents`,
      {
        shop_cipher: shopCipher,
        // Daftar isi paket ikut dicetak agar petugas tahu barang yang dikemas, termasuk pada paket gabungan.
        document_type: 'SHIPPING_LABEL_AND_PACKING_SLIP',
        document_size: 'A6',
      },
    );
    const { doc_url } = validated(
      z.object({ doc_url: z.url({ protocol: /^https$/ }) }),
      await catalogResponse(url, accessToken),
    );
    return await fetchPdf(new URL(doc_url));
  },
};
