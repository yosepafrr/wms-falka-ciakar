import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import { getSupabaseClient } from '@/lib/supabase/client';

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; userId: string };

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    let previousUserId: string | null | undefined;

    const {
      data: { subscription },
    } = getSupabaseClient().auth.onAuthStateChange((_, session) => {
      if (!active) return;

      const userId = session?.user.id ?? null;
      if (previousUserId === userId) return;
      if (previousUserId) queryClient.clear();

      previousUserId = userId;
      setAuth(
        userId ? { status: 'authenticated', userId } : { status: 'anonymous' },
      );
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is missing.');
  return auth;
}
