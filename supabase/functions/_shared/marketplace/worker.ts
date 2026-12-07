import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import { platformSchema, SyncError, validated } from './contracts.ts';
import { rpc } from './database.ts';
import { openTokens, sealTokens } from './security.ts';
import { shopee } from './shopee.ts';
import { tiktok } from './tiktok.ts';

export const providers = { shopee, tiktok };

const claimSchema = z.object({
  eventId: z.uuid(),
  claimId: z.uuid(),
  authorizationId: z.uuid(),
  orderId: z.string(),
  sourceUpdatedAt: z.string().nullable(),
  platform: platformSchema,
  shopId: z.string(),
  accountId: z.string(),
  shopCipher: z.string().nullable(),
  encryptedTokens: z.string(),
});

export async function processMarketplaceEvents(
  database: SupabaseClient,
): Promise<number> {
  let count = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    const next = await rpc(database, 'claim_marketplace_event');
    if (next === null) break;
    const job = validated(claimSchema, next);
    const claim = { p_event_id: job.eventId, p_claim_id: job.claimId };
    try {
      const provider = providers[job.platform];
      const identity = `${job.platform}:${job.accountId}`;
      let tokens = await openTokens(job.encryptedTokens, identity);
      if (tokens.accessExpiresAt <= Math.floor(Date.now() / 1000) + 60) {
        tokens = await provider.refresh(tokens, job.shopId, job.accountId);
        const replaced = await rpc(database, 'rotate_marketplace_tokens', {
          p_authorization_id: job.authorizationId,
          p_previous: job.encryptedTokens,
          p_replacement: await sealTokens(tokens, identity),
        });
        if (replaced !== true) throw new SyncError('authorization_changed');
      }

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
        })) === true
      )
        count++;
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
