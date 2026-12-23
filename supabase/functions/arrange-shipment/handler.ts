import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.0/cors';
import { z } from 'npm:zod@4.6.7';
import { requestUser } from '../_shared/marketplace/access.ts';
import {
  externalId,
  shipmentChoice,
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
/** Tanpa choice, fungsi hanya membaca pilihan pengiriman. */
const inputSchema = z.object({
  orderId: z.uuid(),
  packageId: externalId,
  choice: shipmentChoice.optional(),
});
const shipmentRequest = connectionClaimSchema.extend({
  orderId: z.string(),
  ready: z.boolean(),
  enabled: z.boolean(),
});
const startResult = z.union([
  z.object({ id: z.uuid() }),
  z.object({ code: z.string() }),
]);

function failure(status: number, code: string, detail: string | null = null) {
  return Response.json({ code, detail }, { status, headers });
}

/** Membaca pilihan pengiriman atau mengatur pengiriman satu paket di marketplace. */
export async function arrangeShipment(request: Request): Promise<Response> {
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
    const user = await requestUser(request, database);
    if (user === null) return failure(401, 'unauthenticated');
    if (!['warehouse_admin', 'owner', 'super_admin'].includes(user.role)) {
      return failure(403, 'forbidden');
    }
    const input = inputSchema.safeParse(
      await request.json().catch(() => undefined),
    );
    if (!input.success) return failure(400, 'invalid_request');
    const { orderId, packageId, choice } = input.data;
    const target = { p_order_id: orderId, p_package_id: packageId };

    const found = await rpc(database, 'get_shipment_request', target);
    if (found === null) return failure(404, 'package_not_found');
    const job = validated(shipmentRequest, found);
    if (!job.enabled) return failure(403, 'shipping_disabled');
    if (!job.ready) return failure(409, 'not_ready');

    const tokens = await openTokens(
      job.encryptedTokens,
      `${job.platform}:${job.accountId}`,
    );
    if (tokens.accessExpiresAt <= Math.floor(Date.now() / 1000) + 60) {
      // Token hanya dirotasi worker agar refresh token tidak dipakai dua kali.
      await rpc(database, 'request_order_refresh', { p_order_id: orderId });
      return failure(409, 'token_refreshing');
    }

    const provider = providers[job.platform];
    const shipment = {
      shopId: job.shopId,
      shopCipher: job.shopCipher,
      orderId: job.orderId,
      accessToken: tokens.accessToken,
      packageId,
    };
    if (!choice) {
      return Response.json(
        { options: await provider.getShipmentOptions(shipment) },
        { headers },
      );
    }

    if ((job.platform === 'tiktok') !== (choice.method === 'default')) {
      return failure(400, 'invalid_request');
    }
    const started = validated(
      startResult,
      await rpc(database, 'begin_shipment', {
        ...target,
        p_user_id: user.id,
        p_choice: choice,
      }),
    );
    if (!('id' in started)) return failure(409, started.code);

    let error: SyncError | null = null;
    try {
      await provider.arrangeShipment(shipment, choice);
    } catch (reason) {
      error =
        reason instanceof SyncError
          ? reason
          : new SyncError('provider_unavailable');
    }
    // Hanya penolakan yang jelas dianggap gagal. Tanpa jawaban, pesanan mungkin sudah diatur.
    const status =
      error === null
        ? 'succeeded'
        : error.reason === 'provider_rejected'
          ? 'failed'
          : 'unknown';
    await rpc(database, 'finish_shipment', {
      p_id: started.id,
      p_status: status,
      p_detail: error?.detail ?? error?.reason ?? null,
    }).catch(() => undefined);
    if (status === 'succeeded') {
      return Response.json({ arranged: true }, { headers });
    }
    console.error('Shipment arrangement failed.', { reason: error?.reason });
    return status === 'failed'
      ? failure(409, 'provider_rejected', error?.detail ?? null)
      : failure(502, 'uncertain');
  } catch (error) {
    const reason = error instanceof SyncError ? error.reason : 'internal_error';
    console.error('Shipment request failed.', { reason });
    return failure(
      502,
      reason,
      error instanceof SyncError ? error.detail : null,
    );
  }
}
