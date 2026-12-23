import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

/** Pengguna WMS pemilik sesi pada header Authorization. Null berarti sesi tidak valid. */
export async function requestUser(
  request: Request,
  database: SupabaseClient,
): Promise<{ id: string; role: string } | null> {
  const [, token] =
    /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];
  if (!token) return null;
  const {
    data: { user },
    error: authError,
  } = await database.auth.getUser(token);
  if (authError && (!authError.status || authError.status >= 500)) {
    throw new Error('Session check failed.');
  }
  if (authError || !user) return null;

  const { data: profile, error } = await database
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error('Profile check failed.');
  return {
    id: user.id,
    role: (profile?.role as string | undefined) ?? 'guest',
  };
}

export async function requestRole(request: Request, database: SupabaseClient) {
  return (await requestUser(request, database))?.role ?? null;
}
