import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ChevronRight, CircleCheck, type LucideIcon } from 'lucide-react';
import { Link, useOutletContext } from 'react-router';
import { OperationalDate } from '@/app/OperationalDate';
import { Button } from '@/components/ui/button';
import { CancelRequestBadge } from '@/features/orders/OrderParts';
import type { Profile } from '@/features/auth/RequireProfile';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import type { Database } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utils';

type Deadline =
  Database['public']['Functions']['get_hanca_deadlines']['Returns'][number];
/** Label dan tujuan per tahap. `sewers` mengawali nama penjahitnya. */
export type DeadlineStages = Record<
  string,
  { label: string; to: string; sewers?: string }
>;

const hour = 3_600_000;

/** Sisa waktu dalam kata, dibulatkan ke bawah agar tidak terkesan lebih longgar. */
function remainingText(shipBy: string, now: number) {
  const left = Date.parse(shipBy) - now;
  const minutes = Math.floor(Math.abs(left) / 60_000);
  const hours = Math.floor(minutes / 60);
  const amount =
    hours >= 24
      ? `${Math.floor(hours / 24)} hari ${hours % 24} jam`
      : hours > 0
        ? `${hours} jam`
        : `${minutes} menit`;
  return left < 0 ? `Lewat ${amount}` : `Sisa ${amount}`;
}

function DeadlineRow({
  row,
  now,
  stages,
}: {
  row: Deadline;
  now: number;
  stages: DeadlineStages;
}) {
  const stage = stages[row.stage];
  const left = Date.parse(row.ship_by) - now;
  return (
    <li>
      <Link
        to={stage?.to ?? '/'}
        className={cn(
          'flex items-center gap-3 p-4 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none',
          // Garis tepi memakai bayangan agar posisi isinya tidak bergeser.
          left < 24 * hour
            ? 'shadow-[inset_4px_0_0_var(--danger-foreground)]'
            : 'shadow-[inset_4px_0_0_var(--tape)]',
        )}
      >
        <span className="min-w-0 flex-1 space-y-1 wrap-anywhere">
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <span
              className={cn(
                'rounded-md px-2 py-0.5 font-semibold',
                left < 24 * hour
                  ? 'bg-danger text-danger-foreground'
                  : 'bg-warning text-warning-foreground',
              )}
            >
              {remainingText(row.ship_by, now)}
            </span>
            <span className="font-medium">{stage?.label}</span>
            <CancelRequestBadge requested={row.cancel_requested} />
          </span>
          <span className="block font-semibold">
            {row.product}
            {row.variant ? ` · ${row.variant}` : ''}{' '}
            <span className="tabular-nums">
              ×{stockNumber.format(row.quantity)}
            </span>
          </span>
          {row.sewers && (
            <span className="block text-sm">
              {stage?.sewers} {row.sewers}
            </span>
          )}
          <span className="block text-xs text-muted-foreground">
            Batas kirim {stockDate.format(new Date(row.ship_by))} WIB · Pesanan{' '}
            {row.external_order_id} · {row.store_name}
          </span>
          {row.cancel_by && (
            <span className="block text-xs font-medium text-danger-foreground">
              Batal otomatis {stockDate.format(new Date(row.cancel_by))} WIB
              jika belum dikirim
            </span>
          )}
        </span>
        <ChevronRight
          aria-hidden
          className="size-5 shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function LoadError({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry: () => unknown;
}) {
  return (
    <div role="alert" className="space-y-3 rounded-xl border bg-card p-4">
      <p className="text-sm text-danger-foreground">{children}</p>
      <Button type="button" variant="outline" onClick={() => void onRetry()}>
        Coba lagi
      </Button>
    </div>
  );
}

/** Barang yang harus didahulukan karena batas kirimnya dekat atau lewat. */
export function TodayTarget({
  deadlines,
  stages,
  children,
}: {
  deadlines: UseQueryResult<Deadline[]>;
  stages: DeadlineStages;
  children: ReactNode;
}) {
  return (
    <Section id="today-target" title="Target hari ini">
      <p className="text-sm text-muted-foreground">{children}</p>
      {deadlines.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat batas kirim…
        </p>
      )}
      {deadlines.isError && (
        <LoadError onRetry={deadlines.refetch}>
          Batas kirim gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
        </LoadError>
      )}
      {deadlines.data?.length === 0 && (
        <p className="flex items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          <CircleCheck
            aria-hidden
            className="size-5 shrink-0 text-success-foreground"
          />
          Tidak ada barang yang mendesak.
        </p>
      )}
      {deadlines.data && deadlines.data.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {deadlines.data.map((row) => (
            <DeadlineRow
              key={`${row.order_id}-${row.sku}-${row.stage}`}
              row={row}
              now={deadlines.dataUpdatedAt}
              stages={stages}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Empat angka pekerjaan yang masing-masing membuka halamannya. */
export function WorkCounts({
  items,
}: {
  items: { to: string; label: string; total: number; Icon: LucideIcon }[];
}) {
  return (
    <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-4">
      {items.map(({ to, label, total, Icon }) => (
        <li key={label} className="bg-card">
          <Link
            to={to}
            className="relative block h-full p-4 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none"
          >
            <span
              aria-hidden
              className={cn(
                'absolute top-3 right-3 grid size-8 place-items-center rounded-md',
                total > 0
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground',
              )}
            >
              <Icon className="size-5" />
            </span>
            <span
              className={cn(
                'block text-2xl leading-7 font-semibold tabular-nums',
                total > 0 ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {stockNumber.format(total)}{' '}
              <span className="text-sm font-normal text-muted-foreground">
                pcs
              </span>
            </span>
            <span className="block text-sm">{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Judul halaman kerja PIC dengan ikon yang sama seperti menunya. */
export function PicPageTitle({
  Icon,
  title,
  description,
}: {
  Icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-1">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <Icon aria-hidden className="size-6 shrink-0 text-primary" />
        {title}
      </h1>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

/** Beranda PIC: sapaan, isi, dan tombol Keluar untuk ponsel. */
export function PicHome({
  account,
  children,
}: {
  account: string;
  children: ReactNode;
}) {
  const { display_name: name } = useOutletContext<Profile>();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold wrap-anywhere">
            Halo !! {name}
          </h1>
          <p className="inline-block rounded-md bg-accent px-2 py-0.5 text-sm font-medium text-accent-foreground">
            Akun : {account}
          </p>
        </div>
        <OperationalDate />
      </div>
      {children}
      <SignOutButton className="w-full desktop:hidden" />
    </div>
  );
}
