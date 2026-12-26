import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.0/cors';
import { z } from 'npm:zod@4.6.7';
import { requestRole } from '../_shared/marketplace/access.ts';
import {
  externalId,
  SyncError,
  validated,
} from '../_shared/marketplace/contracts.ts';
import { marketplaceDatabase, rpc } from '../_shared/marketplace/database.ts';
import { openTokens } from '../_shared/marketplace/security.ts';
import {
  connectionClaimSchema,
  providers,
} from '../_shared/marketplace/worker.ts';

const headers = { ...corsHeaders, 'cache-control': 'no-store' };
const inputSchema = z.object({ orderId: z.uuid(), packageId: externalId });
const labelRequest = connectionClaimSchema.extend({
  orderId: z.string(),
  trackingNumber: z.string().nullable(),
  arranged: z.boolean(),
});

function failure(status: number, code: string) {
  return Response.json({ code }, { status, headers });
}

/** Mengambil PDF label dari marketplace. Fungsi ini tidak mengatur pengiriman. */
export async function shippingLabel(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: { ...headers, allow: 'POST' },
    });
  }
  try {
    const database = marketplaceDatabase();
    const role = await requestRole(request, database);
    if (role === null) return failure(401, 'unauthenticated');
    if (!['warehouse_admin', 'owner', 'super_admin'].includes(role)) {
      return failure(403, 'forbidden');
    }
    const input = inputSchema.safeParse(
      await request.json().catch(() => undefined),
    );
    if (!input.success) return failure(400, 'invalid_request');

    const found = await rpc(database, 'get_label_request', {
      p_order_id: input.data.orderId,
      p_package_id: input.data.packageId,
    });
    if (found === null) return failure(404, 'package_not_found');
    const job = validated(labelRequest, found);
    if (!job.arranged) return failure(409, 'not_arranged');

    const tokens = await openTokens(
      job.encryptedTokens,
      `${job.platform}:${job.accountId}`,
    );
    if (tokens.accessExpiresAt <= Math.floor(Date.now() / 1000) + 60) {
      // Token hanya dirotasi worker agar refresh token tidak dipakai dua kali.
      await rpc(database, 'request_order_refresh', {
        p_order_id: input.data.orderId,
      });
      return failure(409, 'token_refreshing');
    }

    const pdf = await providers[job.platform].getLabel({
      shopId: job.shopId,
      shopCipher: job.shopCipher,
      orderId: job.orderId,
      accessToken: tokens.accessToken,
      packageId: input.data.packageId,
      trackingNumber: job.trackingNumber,
    });
    return new Response(pdf, {
      headers: { ...headers, 'content-type': 'application/pdf' },
    });
  } catch (error) {
    const reason = error instanceof SyncError ? error.reason : 'internal_error';
    console.error('Shipping label request failed.', { reason });
    return failure(reason === 'label_not_ready' ? 409 : 502, reason);
  }
}
