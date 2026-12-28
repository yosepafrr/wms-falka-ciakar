import { Buffer } from 'node:buffer';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.0/cors';
import { z } from 'npm:zod@4.6.7';
import { requestRole } from '../_shared/marketplace/access.ts';
import { marketplaceDatabase, rpc } from '../_shared/marketplace/database.ts';

const headers = {
  ...corsHeaders,
  'Access-Control-Allow-Headers':
    corsHeaders['Access-Control-Allow-Headers'] +
    ', x-print-id, x-print-action',
  'cache-control': 'no-store',
};
const result = (status: number) => new Response(null, { status, headers });
const idSchema = z.uuidv4();
const limit = 8 * 1024 * 1024 + 28;

export async function printTransfer(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return result(204);
  if (request.method !== 'POST') return result(405);
  const id = idSchema.safeParse(request.headers.get('x-print-id'));
  if (!id.success) return result(400);
  let step = 'database';
  try {
    const db = marketplaceDatabase();
    if (request.headers.get('content-type') === 'application/octet-stream') {
      step = 'authorization';
      const role = await requestRole(request, db);
      if (!role) return result(401);
      if (!['warehouse_admin', 'owner', 'super_admin'].includes(role))
        return result(403);
      if (Number(request.headers.get('content-length')) > limit)
        return result(413);
      step = 'read_body';
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > limit) return result(413);
      if (bytes.length < 30) return result(400);
      step = 'store';
      await rpc(db, 'put_print_transfer', {
        p_id: id.data,
        p_payload: Buffer.from(bytes).toString('base64'),
      });
      return result(204);
    }
    if (request.headers.get('x-print-action') !== 'take') return result(400);
    step = 'take';
    const payload = await rpc(db, 'take_print_transfer', { p_id: id.data });
    if (typeof payload !== 'string') return result(404);
    step = 'decode';
    return new Response(new Uint8Array(Buffer.from(payload, 'base64')), {
      headers: { ...headers, 'content-type': 'application/octet-stream' },
    });
  } catch (error) {
    console.error('Print transfer failed.', {
      step,
      type: error instanceof Error ? error.name : 'UnknownError',
    });
    return result(503);
  }
}
