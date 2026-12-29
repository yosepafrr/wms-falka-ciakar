import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellRing,
  CircleX,
  PackageCheck,
  PackagePlus,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { hasWarehouseAccess, type ProfileRole } from '@/features/auth/roles';
import { orderDate, platformLabels } from '@/features/orders/order-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { disablePush, enablePush, isPushSupported, syncPush } from './push';
import { useNotificationSound } from './useNotificationSound';
import { useOrderRealtime } from './useOrderRealtime';

const kindLabels = {
  new_order: 'Pesanan masuk',
  cancelled: 'Pesanan dibatalkan',
  ready: 'Barang siap, pilih penyerahan',
} as const;

const kindIcons = {
  new_order: PackagePlus,
  cancelled: CircleX,
  ready: PackageCheck,
} as const;

/** Seller tidak memiliki akses ke detail pesanan gudang, jadi diarahkan ke daftar pesanan tokonya. */
function notificationPath(
  isWarehouse: boolean,
  row: { order_id: string; kind: keyof typeof kindLabels },
) {
  if (isWarehouse) return `/orders?order=${row.order_id}`;
  return row.kind === 'ready' ? '/seller?view=choice' : '/seller?view=all';
}

function PushSetting() {
  const queryClient = useQueryClient();
  const supported = isPushSupported();
  const status = useQuery({
    queryKey: ['push-status'],
    enabled: supported,
    queryFn: syncPush,
    staleTime: Infinity,
  });
  const toggle = useMutation({
    async mutationFn(enable: boolean) {
      if (!enable) {
        await disablePush();
        return 'disabled' as const;
      }
      return enablePush();
    },
    async onSuccess(result) {
      await queryClient.invalidateQueries({ queryKey: ['push-status'] });
      if (result === 'denied')
        toast.error(
          'Izin notifikasi ditolak. Izinkan notifikasi WMS di pengaturan browser, lalu coba lagi.',
        );
      else
        toast.success(
          result === 'enabled'
            ? 'Notifikasi aktif di perangkat ini.'
            : 'Notifikasi dimatikan di perangkat ini.',
        );
    },
    onError() {
      toast.error('Pengaturan notifikasi gagal disimpan. Coba lagi.');
    },
  });

  if (!supported)
    return (
      <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">
        Notifikasi saat aplikasi ditutup belum tersedia di browser ini. Di iPad,
        pasang WMS ke Layar Utama lebih dulu.
      </p>
    );
  const active = status.data === true;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
      <p className="min-w-40 flex-1 text-sm">
        <span className="block font-medium">Notifikasi perangkat ini</span>
        <span className="text-muted-foreground">
          {active
            ? 'Aktif, termasuk saat WMS ditutup.'
            : 'Terima notifikasi saat WMS ditutup.'}
        </span>
      </p>
      <Button
        type="button"
        variant={active ? 'outline' : 'default'}
        disabled={status.isPending || toggle.isPending}
        onClick={() => toggle.mutate(!active)}
      >
        {toggle.isPending ? 'Menyimpan…' : active ? 'Matikan' : 'Aktifkan'}
      </Button>
    </div>
  );
}

export function NotificationBell({ role }: { role: ProfileRole }) {
  const isWarehouse = hasWarehouseAccess(role);
  // Siaran realtime mengikuti RLS gudang. Seller memakai pembaruan berkala.
  useOrderRealtime(isWarehouse);
  const playSound = useNotificationSound();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const known = useRef<Set<string> | undefined>(undefined);
  const notifications = useQuery({
    queryKey: ['order-notifications'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_order_notifications')
        .abortSignal(signal);
      if (error) throw new Error('Could not read notifications.');
      return data;
    },
    refetchInterval: isWarehouse ? 60_000 : 30_000,
  });
  const { mutate: markRead } = useMutation({
    async mutationFn(through: string) {
      const { error } = await getSupabaseClient().rpc(
        'mark_notifications_read',
        { p_through: through },
      );
      if (error) throw new Error('Could not mark notifications as read.');
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['order-notifications'] }),
  });
  const rows = notifications.data ?? [];
  const unread = rows.filter((row) => row.unread).length;

  // Toast hanya untuk notifikasi yang datang setelah halaman dibuka.
  useEffect(() => {
    if (!notifications.data) return;
    const previous = known.current;
    known.current = new Set(notifications.data.map((row) => row.id));
    if (!previous) return;
    const fresh = notifications.data.filter(
      (row) => row.unread && !previous.has(row.id),
    );
    playSound(fresh.map((row) => row.platform));
    if (fresh.length > 3) {
      toast.info(`${fresh.length} notifikasi pesanan baru.`, {
        id: 'order-notifications',
        action: { label: 'Lihat', onClick: () => setOpen(true) },
      });
      return;
    }
    for (const row of fresh)
      toast[row.kind === 'cancelled' ? 'warning' : 'info'](
        `${kindLabels[row.kind]}: ${row.external_order_id}`,
        {
          id: row.id,
          description: row.store_name,
          action: {
            label: 'Buka',
            onClick: () => void navigate(notificationPath(isWarehouse, row)),
          },
        },
      );
  }, [notifications.data, navigate, isWarehouse, playSound]);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Ditandai dibaca saat panel ditutup agar penandanya sempat terlihat.
        if (!next && unread > 0 && rows[0]) markRead(rows[0].created_at);
      }}
    >
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            unread > 0
              ? `Notifikasi, ${unread} belum dibaca`
              : 'Notifikasi, semua sudah dibaca'
          }
        >
          {unread > 0 ? <BellRing aria-hidden /> : <Bell aria-hidden />}
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 min-w-5 rounded-full bg-destructive px-1 text-center text-xs leading-5 font-semibold text-destructive-foreground tabular-nums"
            >
              {unread >= 50 ? '50+' : unread}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full gap-0 overflow-y-auto sm:max-w-md"
      >
        <div className="space-y-4 p-5 pt-6">
          <SheetTitle className="pr-12 text-lg">Notifikasi</SheetTitle>
          <PushSetting />
          {notifications.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              Memuat notifikasi…
            </p>
          )}
          {notifications.isError && (
            <div role="alert" className="space-y-3">
              <p className="text-sm text-danger-foreground">
                Notifikasi gagal dimuat.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void notifications.refetch()}
              >
                Coba lagi
              </Button>
            </div>
          )}
          {notifications.isSuccess && rows.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada notifikasi pesanan.
            </p>
          )}
          {rows.length > 0 && (
            <ul className="divide-y rounded-xl border bg-card">
              {rows.map((row) => {
                const Icon = kindIcons[row.kind];
                return (
                  <li key={row.id}>
                    <Link
                      to={notificationPath(isWarehouse, row)}
                      onClick={() => {
                        setOpen(false);
                        if (unread > 0) markRead(rows[0].created_at);
                      }}
                      className="flex items-start gap-3 p-3 text-sm transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none"
                    >
                      <Icon
                        aria-hidden
                        className={cn(
                          'mt-0.5 size-5 shrink-0',
                          row.kind === 'cancelled'
                            ? 'text-danger-foreground'
                            : 'text-primary',
                        )}
                      />
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        <span className="block font-medium">
                          {kindLabels[row.kind]}
                        </span>
                        <span className="block">{row.external_order_id}</span>
                        <span className="block text-xs text-muted-foreground">
                          {platformLabels[row.platform] ?? row.platform} ·{' '}
                          {row.store_name} ·{' '}
                          {orderDate.format(new Date(row.created_at))}
                        </span>
                      </span>
                      {row.unread && (
                        <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground">
                          Baru
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
