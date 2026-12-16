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
export const label = z.string().trim().min(1).max(500);
export const optionalLabel = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((value) => value || null);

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
};

export type SnapshotRequest = {
  shopId: string;
  shopCipher: string | null;
  orderId: string;
  accessToken: string;
};

export type Connection = { accountId: string; tokens: Tokens; shops: Shop[] };

export type Provider = {
  authorizationUrl(state: string): Promise<string>;
  exchange(code: string, shopId: string | null): Promise<Connection>;
  refresh(tokens: Tokens, shopId: string, accountId: string): Promise<Tokens>;
  getOrder(request: SnapshotRequest): Promise<Order>;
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
      | 'authorization_changed',
  ) {
    super(reason);
  }
}

export async function fetchPayload(
  url: URL,
  init: RequestInit = {},
): Promise<unknown> {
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
    throw new SyncError(
      response.status === 429 || response.status >= 500
        ? 'provider_unavailable'
        : 'provider_rejected',
    );
  }
  try {
    return parsePayload(await response.text());
  } catch {
    throw new SyncError('invalid_provider_response');
  }
}

export function validated<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) throw new SyncError('invalid_provider_response');
  return result.data;
}
