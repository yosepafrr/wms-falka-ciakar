import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useOutletContext } from 'react-router';
import { toast } from 'sonner';
import { LoadingState } from '@/app/LoadingState';
import { Button } from '@/components/ui/button';
import type { Profile } from '@/features/auth/RequireProfile';
import { roleLabels, type ProfileRole } from '@/features/auth/roles';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utils';

type WmsUser =
  Database['public']['Functions']['list_wms_users']['Returns'][number];
const pageSize = 50;
const usersQueryKey = ['wms-users'] as const;

function UserAuthMethods({ user }: { user: WmsUser }) {
  const methods = [
    { label: 'Email', available: user.has_email },
    { label: 'Kata sandi', available: user.has_password },
    { label: 'Google', available: user.has_google },
  ];

  if (methods.some(({ available }) => typeof available !== 'boolean')) {
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        Status metode masuk belum tersedia.
      </p>
    );
  }

  return (
    <ul aria-label="Metode masuk" className="mt-2 flex flex-wrap gap-2">
      {methods.map(({ label, available }) => {
        const Icon = available ? Check : X;
        return (
          <li
            key={label}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium',
              available
                ? 'bg-accent text-accent-foreground'
                : 'bg-muted text-muted-foreground',
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {label}
            <span className="sr-only">
              {available ? ' tersedia' : ' tidak tersedia'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function UserRoleRow({
  user,
  isCurrentUser,
}: {
  user: WmsUser;
  isCurrentUser: boolean;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ProfileRole>();
  const role = draft ?? user.role;
  const userLabel = user.display_name ?? user.email ?? user.id;
  const saveRole = useMutation({
    mutationFn: async (nextRole: ProfileRole) => {
      const { error } = await getSupabaseClient().rpc('set_wms_user_role', {
        p_user_id: user.id,
        p_role: nextRole,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: usersQueryKey });
      setDraft(undefined);
      toast.success('Role pengguna berhasil diperbarui.');
    },
    onError: () =>
      toast.error('Role gagal diperbarui. Muat ulang daftar dan coba lagi.'),
  });

  return (
    <li className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="break-words font-medium">{userLabel}</p>
        {user.display_name && user.email && (
          <p className="break-all text-sm text-muted-foreground">
            {user.email}
          </p>
        )}
        <UserAuthMethods user={user} />
      </div>
      {isCurrentUser ? (
        <p className="text-sm text-muted-foreground">
          {roleLabels[user.role]} · Akun Anda
        </p>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (role !== user.role && !saveRole.isPending)
              saveRole.mutate(role);
          }}
        >
          <select
            aria-label={`Role untuk ${userLabel}`}
            value={role}
            disabled={saveRole.isPending}
            onChange={(event) =>
              setDraft(event.currentTarget.value as ProfileRole)
            }
            className="min-h-11 rounded-md border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring"
          >
            {Object.entries(roleLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            disabled={role === user.role || saveRole.isPending}
          >
            {saveRole.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </form>
      )}
    </li>
  );
}

export function UserManagementPage() {
  const profile = useOutletContext<Profile>();
  const [page, setPage] = useState(0);
  const users = useQuery({
    queryKey: [...usersQueryKey, page],
    queryFn: async ({ signal }) => {
      const { data, error } = await getSupabaseClient()
        .rpc('list_wms_users', { p_offset: page * pageSize })
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Kelola Pengguna
      </h1>
      {users.isPending && <LoadingState />}
      {users.isError && (
        <div className="space-y-3">
          <p role="alert">Daftar pengguna gagal dimuat.</p>
          <Button type="button" onClick={() => void users.refetch()}>
            Coba lagi
          </Button>
        </div>
      )}
      {users.isSuccess && (
        <>
          {users.data.length === 0 ? (
            <p className="text-muted-foreground">
              Belum ada pengguna di halaman ini.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {users.data.slice(0, pageSize).map((user) => (
                <UserRoleRow
                  key={user.id}
                  user={user}
                  isCurrentUser={user.id === profile.id}
                />
              ))}
            </ul>
          )}
          {(page > 0 || users.data.length > pageSize) && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Sebelumnya
              </Button>
              <Button
                variant="outline"
                disabled={users.data.length <= pageSize}
                onClick={() => setPage(page + 1)}
              >
                Berikutnya
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
