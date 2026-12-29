import { parse } from 'npm:lossless-json@4.3.4';
import { z } from 'npm:zod@4.6.7';

export function parsePayload(text: string): unknown {
  return parse(text, undefined, {
    parseNumber(value) {
      const number = Number(value);
      return /^-?\d+$/.test(value) && !Number.isSafeInteger(number)
        ? value
        : number;
    },
  });
}

export const platformSchema = z.enum(['shopee', 'tiktok']);
export type Platform = z.infer<typeof platformSchema>;
export const externalId = z
  .union([z.string(), z.number().int().nonnegative()])
  .transform(String)
  .pipe(z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/));
export const optionalExternalId = externalId
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
export const optionalImageUrl = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .transform((value) => {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  })
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
export const timestamp = z
  .number()
  .int()
  .min(0)
  .max(9_999_999_999)
  .transform((seconds) => new Date(seconds * 1000).toISOString());
// Nilai 0 berarti penyedia belum menetapkan tenggat.
export const optionalTimestamp = z
  .union([z.literal(0).transform(() => null), timestamp])
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
export const label = z.string().trim().min(1).max(500);
export const optionalLabel = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((value) => value || null);

// Keterangan tambahan tidak boleh menggagalkan penyimpanan pesanan.
export const lenientLabel = z
  .string()
  .nullish()
  .catch(null)
  .transform((value) => value?.trim().slice(0, 500) || null);
export const buyerMessage = z
  .string()
  .nullish()
  .catch(null)
  .transform((value) => value?.trim().slice(0, 2000) || null);

export const tokenSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  accessExpiresAt: z.number().int().positive(),
});

export type Tokens = z.infer<typeof tokenSchema>;
export type Shop = {
  external_shop_id: string;
  display_name: string;
  shop_cipher: string | null;
};

export type Order = {
  status: string;
  orderedAt: string;
  updatedAt: string;
  items: {
    product: string;
    variant: string | null;
    sku: string | null;
    quantity: number;
    productId: string | null;
    variantId: string | null;
    imageUrl: string | null;
  }[];
  shipping: {
    shipBy: string | null;
    /** Waktu pembatalan otomatis. Null jika marketplace tidak mengirimnya. */
    cancelBy: string | null;
    /** Pembeli meminta pembatalan dan seller belum memutuskan. */
    cancelRequested: boolean;
    buyerMessage: string | null;
    shippingService: string | null;
    shippingCarrier: string | null;
    packages: OrderPackage[];
  };
};

export type OrderPackage = {
  id: string;
  trackingNumber: string | null;
  carrier: string | null;
};

export type SnapshotRequest = {
  shopId: string;
  shopCipher: string | null;
  orderId: string;
  accessToken: string;
};

export type LabelRequest = SnapshotRequest & {
  packageId: string;
  trackingNumber: string | null;
};

export type LabelProvider = {
  getLabel(request: LabelRequest): Promise<Uint8Array<ArrayBuffer>>;
};

export const shipmentChoice = z.discriminatedUnion('method', [
  // Cara serah barang mengikuti pengaturan toko di marketplace.
  z.object({ method: z.literal('default') }),
  z.object({ method: z.literal('dropoff') }),
  z.object({
    method: z.literal('pickup'),
    addressId: externalId.nullable(),
    pickupTimeId: z.string().min(1).max(200).nullable(),
  }),
]);
export type ShipmentChoice = z.infer<typeof shipmentChoice>;

export type ShipmentOption = ShipmentChoice & {
  address: string | null;
  date: string | null;
  time: string | null;
  recommended: boolean;
};

export type ShipmentRequest = SnapshotRequest & { packageId: string };

export type ShipmentProvider = {
  /** Kosong berarti paket ini memerlukan isian yang hanya tersedia di Seller Center. */
  getShipmentOptions(request: ShipmentRequest): Promise<ShipmentOption[]>;
  arrangeShipment(
    request: ShipmentRequest,
    choice: ShipmentChoice,
  ): Promise<void>;
};

export type Connection = { accountId: string; tokens: Tokens; shops: Shop[] };

export type Provider = {
  authorizationUrl(state: string): Promise<string>;
  exchange(code: string, shopId: string | null): Promise<Connection>;
  refresh(tokens: Tokens, shopId: string, accountId: string): Promise<Tokens>;
  getOrder(request: SnapshotRequest): Promise<Order>;
  getOrders(
    request: Omit<SnapshotRequest, 'orderId'>,
    orderIds: string[],
  ): Promise<Map<string, Order>>;
};

export type CatalogRequest = Omit<SnapshotRequest, 'orderId'>;

export type CatalogVariant = {
  id: string;
  name: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: string | null;
  currency: string | null;
  stock: number | null;
};

export type CatalogProduct = {
  display_name: string;
  description: string | null;
  category: string | null;
  source_status: string | null;
  images: string[];
  variants: CatalogVariant[];
};

export type CatalogProvider = {
  listProducts(
    request: CatalogRequest,
    cursor: string | null,
  ): Promise<{ ids: string[]; nextCursor: string | null }>;
  getProduct(request: CatalogRequest, id: string): Promise<CatalogProduct>;
};

export type OrderWindow = { from: string; to: string };

export type OrderListProvider = {
  listOrders(
    request: CatalogRequest,
    window: OrderWindow,
    cursor: string | null,
  ): Promise<{ ids: string[]; nextCursor: string | null }>;
};

export type MarketplaceReturn = {
  id: string;
  orderId: string;
  /** Status asli penyedia. Artinya dibaca di database. */
  status: string;
  /** False berarti pembeli hanya meminta uang kembali. */
  needsGoods: boolean;
  withCourier: boolean;
  viaMarketplace: boolean;
  trackingNumber: string | null;
  carrier: string | null;
  reason: string | null;
  items: {
    product: string | null;
    variant: string | null;
    sku: string | null;
    quantity: number;
  }[];
  requestedAt: string;
  updatedAt: string;
  respondBy: string | null;
};

export type ReturnTracking = {
  id: string;
  logisticsStatus: string | null;
  updatedAt: string | null;
  trackingNumber: string | null;
  viaMarketplace: boolean | null;
};

export type ReturnProvider = {
  listReturns(
    request: CatalogRequest,
    window: OrderWindow,
    cursor: string | null,
  ): Promise<{ returns: MarketplaceReturn[]; nextCursor: string | null }>;
  /** Hanya untuk penyedia yang menyediakan posisi paket retur. */
  getReturnTracking?(
    request: CatalogRequest,
    returnId: string,
  ): Promise<ReturnTracking>;
};

export function unixSeconds(value: string) {
  return String(Math.floor(Date.parse(value) / 1000));
}

export const catalogPrice = z
  .union([z.number().nonnegative(), z.string().regex(/^\d+(?:\.\d+)?$/)])
  .transform(String)
  .nullish()
  .catch(null);

export class SyncError extends Error {
  constructor(
    readonly reason:
      | 'provider_unavailable'
      | 'provider_rejected'
      | 'invalid_provider_response'
      | 'order_not_ready'
      | 'authorization_changed'
      | 'label_not_ready',
    /** Alasan dari marketplace untuk ditampilkan kepada operator. */
    readonly detail: string | null = null,
  ) {
    super(reason);
  }
}

export function providerMessage(payload: unknown) {
  return (
    z
      .object({ message: lenientLabel })
      .safeParse(payload)
      .data?.message?.slice(0, 300) ?? null
  );
}

async function fetchProvider(url: URL, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new SyncError('provider_unavailable');
  }
  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) {
      throw new SyncError('provider_unavailable');
    }
    throw new SyncError(
      'provider_rejected',
      providerMessage(await response.json().catch(() => null)),
    );
  }
  return response;
}

export async function fetchPayload(
  url: URL,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetchProvider(url, init);
  try {
    return parsePayload(await response.text());
  } catch {
    throw new SyncError('invalid_provider_response');
  }
}

/** Mengunduh dokumen label dan menolak respons yang bukan PDF. */
export async function fetchPdf(url: URL, init: RequestInit = {}) {
  const response = await fetchProvider(url, init);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new SyncError('provider_unavailable');
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new SyncError('provider_rejected');
  }
  return bytes;
}

export function validated<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) throw new SyncError('invalid_provider_response');
  return result.data;
}
