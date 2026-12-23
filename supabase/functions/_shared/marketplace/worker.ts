import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import { platformSchema, SyncError, validated } from './contracts.ts';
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
  eventId: z.uuid(),
  claimId: z.uuid(),
  orderId: z.string(),
  sourceUpdatedAt: z.string().nullable(),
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
    const next = await rpc(database, 'claim_marketplace_event');
    if (next === null) break;
    const job = validated(claimSchema, next);
    const claim = { p_event_id: job.eventId, p_claim_id: job.claimId };
    try {
      const provider = providers[job.platform];
      const tokens = await loadMarketplaceTokens(database, job);

      const order = await provider.getOrder({
        shopId: job.shopId,
        shopCipher: job.shopCipher,
        orderId: job.orderId,
        accessToken: tokens.accessToken,
      });
      if (
        job.sourceUpdatedAt &&
        Date.parse(order.updatedAt) < Date.parse(job.sourceUpdatedAt)
      ) {
        throw new SyncError('order_not_ready');
      }
      if (
        (await rpc(database, 'complete_marketplace_event', {
          ...claim,
          p_source_status: order.status,
          p_ordered_at: order.orderedAt,
          p_source_updated_at: order.updatedAt,
          p_items: order.items,
          p_details: order.shipping,
        })) === true
      ) {
        count++;
      }
    } catch (error) {
      const reason =
        error instanceof SyncError ? error.reason : 'processing_error';
      console.warn('Marketplace order processing failed.', {
        eventId: job.eventId,
        platform: job.platform,
        reason,
      });
      await rpc(database, 'fail_marketplace_event', {
        ...claim,
        p_reason: reason,
      });
    }
  }
  return count;
}
