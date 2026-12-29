import { LosslessNumber, stringify } from 'npm:lossless-json@4.3.4';
import { z } from 'npm:zod@4.6.7';
import {
  buyerMessage,
  catalogPrice,
  type CatalogProvider,
  type CatalogVariant,
  externalId,
  type Order,
  type OrderListProvider,
  fetchPayload,
  fetchPdf,
  label,
  type LabelProvider,
  lenientLabel,
  optionalExternalId,
  optionalImageUrl,
  optionalLabel,
  optionalTimestamp,
  type OrderPackage,
  type Provider,
  providerMessage,
  type ReturnProvider,
  type ShipmentOption,
  type ShipmentProvider,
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
      z
        .object({
          order_sn: externalId,
          order_status: label,
          create_time: timestamp,
          update_time: timestamp,
          ship_by_date: optionalTimestamp,
          message_to_seller: buyerMessage,
          checkout_shipping_carrier: lenientLabel,
          shipping_carrier: lenientLabel,
          package_list: z
            .array(
              z.object({
                package_number: externalId,
                shipping_carrier: lenientLabel,
              }),
            )
            .nullish()
            .catch(null),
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
        })
        .nullable()
        .catch(null),
    ),
  }),
});

const orderListResult = z.object({
  order_list: z.array(z.object({ order_sn: externalId })).default([]),
  more: z.boolean(),
  next_cursor: z.string().max(2048).nullish(),
});

const returnListResult = z.object({
  return: z
    .array(
      z.object({
        return_sn: externalId,
        order_sn: externalId,
        status: label,
        create_time: timestamp,
        update_time: timestamp,
        reason: lenientLabel,
        tracking_number: lenientLabel,
        needs_logistics: z.boolean().nullish(),
        return_solution: z.number().int().nullish().catch(null),
        return_refund_request_type: z.number().int().nullish().catch(null),
        validation_type: lenientLabel,
        return_seller_due_date: optionalTimestamp,
        item: z
          .array(
            z.object({
              name: lenientLabel,
              item_sku: lenientLabel,
              variation_sku: lenientLabel,
              amount: z.number().int().positive(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  more: z.boolean(),
});
const returnTrackingResult = z.object({
  reverse_logistics_status: lenientLabel,
  reverse_logistics_update_time: optionalTimestamp,
  tracking_number: lenientLabel,
  validation_type: lenientLabel,
  post_return_logistics_update_time: optionalTimestamp,
  rts_tracking_number: lenientLabel,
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
    throw new SyncError('provider_rejected', providerMessage(payload));
  }
  return validated(z.object({ response: z.unknown() }), payload).response;
}

// Resi baru tersedia setelah pengiriman diatur.
const trackedStatuses = ['PROCESSED', 'SHIPPED', 'TO_CONFIRM_RECEIVE'];

async function trackingNumber(
  request: { shopId: string; accessToken: string; orderId: string },
  packageNumber: string,
) {
  const url = await shopeeUrl(
    '/api/v2/logistics/get_tracking_number',
    request.accessToken,
    request.shopId,
  );
  url.searchParams.set('order_sn', request.orderId);
  url.searchParams.set('package_number', packageNumber);
  try {
    return validated(
      z.object({ tracking_number: lenientLabel }),
      await productResponse(url),
    ).tracking_number;
  } catch (error) {
    // Pesanan tetap disimpan. Resi diisi pada pembaruan berikutnya.
    if (!(error instanceof SyncError)) throw error;
    console.warn('Shopee tracking number is unavailable.', {
      reason: error.reason,
    });
    return null;
  }
}

const documentResults = z.object({
  result_list: z
    .array(
      z.object({
        status: optionalLabel,
        fail_error: optionalLabel,
        suggest_shipping_document_type: optionalLabel,
        selectable_shipping_document_type: z.array(z.string()).nullish(),
      }),
    )
    .default([]),
});

async function shopeePost(
  path: string,
  request: { shopId: string; accessToken: string },
  body: unknown,
) {
  return {
    url: await shopeeUrl(path, request.accessToken, request.shopId),
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
  };
}

const neededFields = z.array(z.string()).nullish();
const shippingParameter = z.object({
  info_needed: z.object({ pickup: neededFields, dropoff: neededFields }),
  pickup: z
    .object({
      address_list: z
        .array(
          z.object({
            address_id: externalId,
            address: lenientLabel,
            city: lenientLabel,
            address_flag: z.array(z.string()).nullish(),
            time_slot_list: z
              .array(
                z.object({
                  date: optionalTimestamp,
                  time_text: lenientLabel,
                  pickup_time_id: z.string().min(1),
                  flags: z.array(z.string()).nullish(),
                }),
              )
              .nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});

/** Hanya pilihan yang seluruh isiannya disediakan API. Sisanya diatur di Seller Center. */
function shipmentOptions(
  parameter: z.infer<typeof shippingParameter>,
): ShipmentOption[] {
  const { pickup, dropoff } = parameter.info_needed;
  const options: ShipmentOption[] = [];
  if (pickup?.every((key) => ['address_id', 'pickup_time_id'].includes(key))) {
    const addresses = [...(parameter.pickup?.address_list ?? [])].sort(
      (a, b) =>
        Number(b.address_flag?.includes('pickup_address') ?? false) -
        Number(a.address_flag?.includes('pickup_address') ?? false),
    );
    for (const entry of addresses) {
      const base = {
        method: 'pickup' as const,
        addressId: entry.address_id,
        address: [entry.address, entry.city].filter(Boolean).join(', ') || null,
      };
      // Sebagian kurir tidak memberi jadwal. Shopee lalu menentukan waktunya sendiri.
      if (!entry.time_slot_list?.length) {
        options.push({
          ...base,
          pickupTimeId: null,
          date: null,
          time: null,
          recommended: false,
        });
      }
      for (const slot of entry.time_slot_list ?? []) {
        options.push({
          ...base,
          pickupTimeId: slot.pickup_time_id,
          date: slot.date,
          time: slot.time_text,
          recommended: slot.flags?.includes('recommended') ?? false,
        });
      }
    }
    if (pickup.length === 0 && addresses.length === 0) {
      options.push({
        method: 'pickup',
        addressId: null,
        pickupTimeId: null,
        address: null,
        date: null,
        time: null,
        recommended: false,
      });
    }
  }
  if (dropoff?.length === 0) {
    options.push({
      method: 'dropoff',
      address: null,
      date: null,
      time: null,
      recommended: false,
    });
  }
  return options;
}

async function documentResult(
  path: string,
  request: { shopId: string; accessToken: string },
  entry: Record<string, string>,
) {
  const { url, init } = await shopeePost(path, request, {
    order_list: [entry],
  });
  const payload = await fetchPayload(url, init);
  if (validated(resultSchema, payload).error) {
    throw new SyncError('provider_rejected');
  }
  return validated(z.object({ response: documentResults }), payload).response
    .result_list[0];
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

export const shopee: Provider &
  CatalogProvider &
  OrderListProvider &
  LabelProvider &
  ReturnProvider &
  ShipmentProvider = {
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
  async listReturns({ shopId, accessToken }, window, cursor) {
    const url = await shopeeUrl(
      '/api/v2/returns/get_return_list',
      accessToken,
      shopId,
    );
    const page = Number(cursor ?? 0);
    url.searchParams.set('page_no', String(page));
    url.searchParams.set('page_size', '100');
    url.searchParams.set('update_time_from', unixSeconds(window.from));
    url.searchParams.set('update_time_to', unixSeconds(window.to));
    const result = validated(returnListResult, await productResponse(url));
    if (result.more && result.return.length === 0) {
      throw new SyncError('invalid_provider_response');
    }
    return {
      returns: result.return.map((entry) => ({
        id: entry.return_sn,
        orderId: entry.order_sn,
        status: entry.status,
        // return_solution 1 berarti hanya uang yang dikembalikan.
        needsGoods:
          entry.needs_logistics !== false && entry.return_solution !== 1,
        // 1: diajukan saat paket masih di jalan. 2: ditolak pembeli di tempat.
        withCourier: [1, 2].includes(entry.return_refund_request_type ?? 0),
        viaMarketplace: entry.validation_type === 'warehouse_validation',
        // Resi menuju gudang Shopee tidak pernah sampai ke gudang kita.
        trackingNumber:
          entry.validation_type === 'warehouse_validation'
            ? null
            : entry.tracking_number,
        carrier: null,
        reason: entry.reason,
        items: entry.item.map((item) => ({
          product: item.name,
          variant: null,
          sku: item.variation_sku ?? item.item_sku,
          quantity: item.amount,
        })),
        requestedAt: entry.create_time,
        updatedAt: entry.update_time,
        respondBy: entry.return_seller_due_date,
      })),
      nextCursor: result.more ? String(page + 1) : null,
    };
  },
  async getReturnTracking({ shopId, accessToken }, returnId) {
    const url = await shopeeUrl(
      '/api/v2/returns/get_reverse_tracking_info',
      accessToken,
      shopId,
    );
    url.searchParams.set('return_sn', returnId);
    const entry = validated(returnTrackingResult, await productResponse(url));
    const viaMarketplace = entry.validation_type
      ? entry.validation_type === 'warehouse_validation'
      : null;
    return {
      id: returnId,
      logisticsStatus: entry.reverse_logistics_status,
      updatedAt:
        entry.post_return_logistics_update_time ??
        entry.reverse_logistics_update_time,
      trackingNumber: viaMarketplace
        ? entry.rts_tracking_number
        : entry.tracking_number,
      viaMarketplace,
    };
  },
  async getOrder(request) {
    const orders = await shopee.getOrders(request, [request.orderId]);
    const order = orders.get(request.orderId);
    if (!order) throw new SyncError('order_not_ready');
    return order;
  },
  async getOrders({ shopId, accessToken }, orderIds) {
    const url = await shopeeUrl(
      '/api/v2/order/get_order_detail',
      accessToken,
      shopId,
    );
    url.searchParams.set('order_sn_list', orderIds.join(','));
    url.searchParams.set(
      'response_optional_fields',
      'item_list,package_list,shipping_carrier',
    );
    const payload = await fetchPayload(url);
    if (validated(resultSchema, payload).error) {
      throw new SyncError('provider_rejected');
    }
    const orders = new Map<string, Order>();
    const requested = new Set(orderIds);
    for (const order of validated(orderResult, payload).response.order_list) {
      if (!order) continue;
      const orderId = order.order_sn;
      if (!requested.has(orderId)) continue;
      const packages: OrderPackage[] = [];
      for (const entry of order.package_list ?? []) {
        packages.push({
          id: entry.package_number,
          trackingNumber: trackedStatuses.includes(order.order_status)
            ? await trackingNumber(
                { shopId, accessToken, orderId },
                entry.package_number,
              )
            : null,
          carrier: entry.shipping_carrier ?? order.shipping_carrier,
        });
      }
      const result: Order = {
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
        shipping: {
          shipBy: order.ship_by_date,
          // Shopee hanya mengirim batas kirim, tanpa waktu pembatalan otomatis.
          cancelBy: null,
          // Permintaan batal di Shopee sudah berupa status IN_CANCEL.
          cancelRequested: order.order_status === 'IN_CANCEL',
          buyerMessage: order.message_to_seller,
          shippingService: order.checkout_shipping_carrier,
          shippingCarrier: order.shipping_carrier,
          packages,
        },
      };
      orders.set(orderId, result);
    }
    return orders;
  },
  async getShipmentOptions(request) {
    const url = await shopeeUrl(
      '/api/v2/logistics/get_shipping_parameter',
      request.accessToken,
      request.shopId,
    );
    url.searchParams.set('order_sn', request.orderId);
    url.searchParams.set('package_number', request.packageId);
    return shipmentOptions(
      validated(shippingParameter, await productResponse(url)),
    );
  },
  async arrangeShipment(request, choice) {
    if (choice.method === 'default') throw new SyncError('provider_rejected');
    const url = await shopeeUrl(
      '/api/v2/logistics/ship_order',
      request.accessToken,
      request.shopId,
    );
    const send = async (target: Record<string, string>) => {
      const payload = await fetchPayload(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // ID alamat dikirim sebagai angka utuh karena dapat melebihi batas aman JavaScript.
        body: stringify({
          order_sn: request.orderId,
          ...target,
          [choice.method]:
            choice.method === 'pickup'
              ? {
                  ...(choice.addressId
                    ? { address_id: numericId(choice.addressId) }
                    : {}),
                  ...(choice.pickupTimeId
                    ? { pickup_time_id: choice.pickupTimeId }
                    : {}),
                }
              : {},
        }),
      });
      if (validated(resultSchema, payload).error) {
        throw new SyncError('provider_rejected', providerMessage(payload));
      }
    };
    try {
      await send({ package_number: request.packageId });
    } catch (error) {
      // Shopee menolak nomor paket untuk pesanan yang tidak dipecah. Penolakan ini berarti
      // belum ada yang diatur. Nomor paket tetap dikirim lebih dulu agar pesanan yang dipecah
      // tidak pernah diatur tanpa menyebut paketnya.
      const unsplit =
        error instanceof SyncError &&
        error.reason === 'provider_rejected' &&
        /unsplit order/i.test(error.detail ?? '');
      if (!unsplit) throw error;
      await send({});
    }
  },
  async getLabel(request) {
    const base = {
      order_sn: request.orderId,
      package_number: request.packageId,
    };
    const parameter = await documentResult(
      '/api/v2/logistics/get_shipping_document_parameter',
      request,
      base,
    );
    const type = parameter?.selectable_shipping_document_type?.includes(
      'THERMAL_AIR_WAYBILL',
    )
      ? 'THERMAL_AIR_WAYBILL'
      : (parameter?.suggest_shipping_document_type ?? 'NORMAL_AIR_WAYBILL');
    const entry = { ...base, shipping_document_type: type };
    // Tugas ini hanya menyiapkan dokumen. Pengiriman pesanan tidak diubah.
    await documentResult(
      '/api/v2/logistics/create_shipping_document',
      request,
      request.trackingNumber
        ? { ...entry, tracking_number: request.trackingNumber }
        : entry,
    );
    for (let attempt = 0; ; attempt++) {
      const result = await documentResult(
        '/api/v2/logistics/get_shipping_document_result',
        request,
        entry,
      );
      if (result?.status === 'READY') break;
      if (result?.status !== 'PROCESSING') {
        throw new SyncError('provider_rejected');
      }
      if (attempt >= 7) throw new SyncError('label_not_ready');
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const { url, init } = await shopeePost(
      '/api/v2/logistics/download_shipping_document',
      request,
      { shipping_document_type: type, order_list: [base] },
    );
    return await fetchPdf(url, init);
  },
};
