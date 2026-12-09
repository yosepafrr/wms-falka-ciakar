import { replace, type LoaderFunctionArgs } from 'react-router';
import { getSupabaseClient } from '@/lib/supabase/client';
import { logAuthError } from './auth-error';

export async function completeGoogleSignIn({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const code = params.get('code');

  if (!code || params.has('error') || params.has('error_code')) {
    return replace('/login?google=retry');
  }

  try {
    const { data, error } =
      await getSupabaseClient().auth.exchangeCodeForSession(code);
    if (error) throw error;
    if (data.session) return replace('/');
  } catch (error) {
    logAuthError('Google sign-in callback', error);
  }

  return replace('/login?google=retry');
}
