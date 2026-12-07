import {
  createClient,
  type SupabaseClient,
} from 'npm:@supabase/supabase-js@2.120.0';
import { requiredEnv } from './security.ts';

export function marketplaceDatabase(): SupabaseClient {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const key = keys
    ? (JSON.parse(keys) as Record<string, string>).default
    : undefined;
  return createClient(
    requiredEnv('SUPABASE_URL'),
    key || requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(2500) }),
      },
    },
  );
}

export async function rpc(
  database: SupabaseClient,
  name: string,
  args?: Record<string, unknown>,
): Promise<unknown> {
  const { data, error, status } = await database.rpc(name, args);
  if (error) {
    console.error('Marketplace database operation failed.', {
      operation: name,
      status,
      code: error.code,
    });
    throw new Error('Marketplace database operation failed.');
  }
  return data;
}
