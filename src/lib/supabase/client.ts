import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function isProjectUrl(value: string | undefined): value is string {
  if (!value || !URL.canParse(value)) return false;

  const url = new URL(value);
  const trustedProtocol =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && localHosts.has(url.hostname));

  return (
    trustedProtocol &&
    url.pathname === '/' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
}

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const client =
  isProjectUrl(projectUrl) &&
  publishableKey &&
  /^sb_publishable_[\w-]+$/.test(publishableKey)
    ? createClient<Database>(projectUrl, publishableKey, {
        auth: { flowType: 'pkce', detectSessionInUrl: false },
      })
    : null;

export const isSupabaseConfigured = client !== null;

export function getSupabaseClient() {
  if (!client)
    throw new Error('Supabase environment configuration is invalid.');
  return client;
}
