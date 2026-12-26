import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, X } from 'lucide-react';
import { useOutletContext } from 'react-router';
import { toast } from 'sonner';
import { LoadingState } from '@/app/LoadingState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { Profile } from '@/features/auth/RequireProfile';
import { roleLabels, type ProfileRole } from '@/features/auth/roles';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utils';

type WmsUser =
  Database['public']['Functions']['list_wms_users']['Returns'][number];
const pageSize = 50;
const usersQueryKey = ['wms-users'] as const;
const roleOptions = (Object.keys(roleLabels) as ProfileRole[]).map((value) => ({
  value,
  label: roleLabels[value],
}));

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

function UserNameForm({
  user,
  onClose,
}: {
  user: WmsUser;
  onClose: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [name, setName] = useState(user.display_name ?? '');
  const saveName = useMutation({
    mutationFn: async () => {
      const { error } = await getSupabaseClient().rpc('set_wms_user_name', {
        p_user_id: user.id,
        p_name: name,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: usersQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['profile', user.id] }),
      ]);
      toast.success('Nama pengguna disimpan.');
      onClose();
    },
    onError: () => toast.error('Nama gagal disimpan. Coba lagi.'),
  });

  return (
    <form
      className="mb-2 flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saveName.isPending) saveName.mutate();
      }}
    >
      <div className="flex min-w-48 flex-1 flex-col gap-1">
        <Label htmlFor={id}>Nama untuk {user.email ?? user.id}</Label>
        <Input
          id={id}
          value={name}
          maxLength={60}
          autoFocus
          disabled={saveName.isPending}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={saveName.isPending}>
        {saveName.isPending ? 'Menyimpan…' : 'Simpan nama'}
      </Button>
      <Button
        type="button"
        variant="ghost"
        disabled={saveName.isPending}
        onClick={onClose}
      >
        Batal
      </Button>
    </form>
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
  const [editingName, setEditingName] = useState(false);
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
        {editingName ? (
          <UserNameForm user={user} onClose={() => setEditingName(false)} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="min-w-0 font-medium wrap-anywhere">{userLabel}</p>
              <Button
                type="button"
                variant="ghost"
                aria-label={`${user.display_name ? 'Ubah' : 'Isi'} nama ${userLabel}`}
                onClick={() => setEditingName(true)}
              >
                <Pencil aria-hidden />
                {user.display_name ? 'Ubah nama' : 'Isi nama'}
              </Button>
            </div>
            {user.display_name && user.email && (
              <p className="break-all text-sm text-muted-foreground">
                {user.email}
              </p>
            )}
          </>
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
          <Select<ProfileRole>
            aria-label={`Role untuk ${userLabel}`}
            value={role}
            disabled={saveRole.isPending}
            onValueChange={setDraft}
            className="w-40"
            options={roleOptions}
          />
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
      <h1 className="text-2xl font-semibold">Kelola Pengguna</h1>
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
