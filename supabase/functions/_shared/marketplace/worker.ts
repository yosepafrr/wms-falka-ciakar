import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import {
  type Order,
  platformSchema,
  SyncError,
  validated,
} from './contracts.ts';
import { rpc } from './database.ts';
import { openTokens, sealTokens } from './security.ts';
import { shopee } from './shopee.ts';
import { tiktok } from './tiktok.ts';

export const providers = { shopee, tiktok };

export const connectionClaimSchema = z.object({
  authorizationId: z.uuid(),
  platform: platformSchema,
  shopId: z.string(),
  accountId: z.string(),
  shopCipher: z.string().nullable(),
  encryptedTokens: z.string(),
});

const claimSchema = connectionClaimSchema.extend({
  claimId: z.uuid(),
  orders: z
    .array(
      z.object({ orderId: z.string(), sourceUpdatedAt: z.string().nullable() }),
    )
    .min(1)
    .max(10),
});

export async function loadMarketplaceTokens(
  database: SupabaseClient,
  job: z.infer<typeof connectionClaimSchema>,
) {
  const identity = `${job.platform}:${job.accountId}`;
  const tokens = await openTokens(job.encryptedTokens, identity);
  if (tokens.accessExpiresAt > Math.floor(Date.now() / 1000) + 60) {
    return tokens;
  }

  const refreshed = await providers[job.platform].refresh(
    tokens,
    job.shopId,
    job.accountId,
  );
  const replaced = await rpc(database, 'rotate_marketplace_tokens', {
    p_authorization_id: job.authorizationId,
    p_previous: job.encryptedTokens,
    p_replacement: await sealTokens(refreshed, identity),
  });
  if (replaced !== true) throw new SyncError('authorization_changed');
  return refreshed;
}

export async function processMarketplaceEvents(
  database: SupabaseClient,
  deadline = Number.POSITIVE_INFINITY,
): Promise<number> {
  let count = 0;
  for (let attempt = 0; attempt < 5 && Date.now() < deadline; attempt++) {
    const next = await rpc(database, 'claim_marketplace_batch');
    if (next === null) break;
    const job = validated(claimSchema, next);
    const ids = job.orders.map(({ orderId }) => orderId);
    let results: Map<string, Order | { reason: string }>;
    try {
      const tokens = await loadMarketplaceTokens(database, job);
      results = await providers[job.platform].getOrders(
        {
          shopId: job.shopId,
          shopCipher: job.shopCipher,
          accessToken: tokens.accessToken,
        },
        ids,
      );
    } catch (error) {
      const reason =
        error instanceof SyncError ? error.reason : 'processing_error';
      console.warn('Marketplace order batch failed.', {
        platform: job.platform,
        reason,
      });
      results = new Map(ids.map((id) => [id, { reason }]));
    }
    const saved = await rpc(database, 'finish_marketplace_batch', {
      p_claim_id: job.claimId,
      p_results: Object.fromEntries(results),
    });
    count += validated(z.number().int().nonnegative(), saved);
  }
  return count;
}
