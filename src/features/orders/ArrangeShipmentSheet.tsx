import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { CircleCheck, TriangleAlert, Truck } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { runAll } from '@/lib/run-all';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  orderNumber,
  platformLabels,
  packageKey as keyOf,
  type PackageTarget,
} from './order-format';

const optionSchema = z.object({
  method: z.enum(['default', 'pickup', 'dropoff']),
  addressId: z.string().nullish(),
  pickupTimeId: z.string().nullish(),
  address: z.string().nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  recommended: z.boolean(),
});
type Option = z.infer<typeof optionSchema>;
type Result = { status: 'done' | 'failed' | 'uncertain'; message: string };

const failures: Record<string, string> = {
  shipping_disabled:
    'Atur pengiriman belum diizinkan untuk toko ini. Owner atau Super Admin dapat mengizinkannya di Toko Marketplace.',
  not_ready:
    'Pesanan ini tidak lagi menunggu diatur. Muat ulang daftar untuk melihat status terbaru.',
  already_requested:
    'Pengiriman paket ini baru saja diatur. Tunggu status terbaru sebelum mencoba lagi.',
  package_not_found:
    'Paket tidak lagi ditemukan pada pesanan ini. Sinkronkan pesanan, lalu coba lagi.',
  token_refreshing:
    'Akses toko sedang diperbarui. Coba lagi sekitar satu menit lagi.',
  provider_unavailable: 'Marketplace sedang tidak merespons. Coba lagi nanti.',
  provider_rejected: 'Marketplace menolak permintaan ini.',
  uncertain:
    'Marketplace tidak memberi jawaban, jadi pengiriman mungkin sudah diatur. Tunggu status terbaru sebelum mencoba lagi.',
  forbidden: 'Akun Anda tidak memiliki akses untuk mengatur pengiriman.',
  unauthenticated: 'Sesi Anda berakhir. Masuk kembali, lalu coba lagi.',
};

class ShipmentError extends Error {
  readonly uncertain: boolean;
  constructor(message: string, uncertain: boolean) {
    super(message);
    this.uncertain = uncertain;
  }
}

async function callShipment(target: PackageTarget, option?: Option) {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    'arrange-shipment',
    {
      body: {
        orderId: target.orderId,
        packageId: target.item.id,
        ...(option && {
          choice:
            option.method === 'pickup'
              ? {
                  method: option.method,
                  addressId: option.addressId ?? null,
                  pickupTimeId: option.pickupTimeId ?? null,
                }
              : { method: option.method },
        }),
      },
    },
  );
  if (!error) return data;
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const body = z
      .object({ code: z.string(), detail: z.string().nullish() })
      .safeParse(await response.json().catch(() => null)).data;
    if (body)
      throw new ShipmentError(
        [
          failures[body.code] ?? 'Permintaan gagal diproses. Coba lagi nanti.',
          body.detail && `Pesan marketplace: ${body.detail}`,
        ]
          .filter(Boolean)
          .join(' '),
        body.code === 'uncertain' || body.code === 'already_requested',
      );
  }
  // Koneksi terputus setelah permintaan dikirim: hasilnya belum pasti.
  throw new ShipmentError(
    option
      ? (failures.uncertain ?? '')
      : 'Pilihan pengiriman gagal dimuat. Periksa koneksi, lalu coba lagi.',
    Boolean(option),
  );
}

const pickupDay = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Jakarta',
});

function optionLabel(option: Option) {
  if (option.method === 'default') return 'Sesuai pengaturan toko';
  if (option.method === 'dropoff') return 'Antar ke counter';
  const schedule = [
    option.date && pickupDay.format(new Date(option.date)),
    option.time,
  ].filter(Boolean);
  return schedule.length
    ? `Dijemput ${schedule.join(', ')}`
    : 'Dijemput, jadwal dari kurir';
}

type Loaded = { options: Option[] } | { error: string };

async function loadOptions(targets: PackageTarget[]) {
  const loaded = new Map<string, Loaded>();
  await runAll(targets, async (target) => {
    try {
      const { options } = z
        .object({ options: z.array(optionSchema) })
        .parse(await callShipment(target));
      loaded.set(keyOf(target), { options });
    } catch (error) {
      loaded.set(keyOf(target), {
        error:
          error instanceof ShipmentError
            ? error.message
            : 'Pilihan pengiriman tidak valid. Coba lagi nanti.',
      });
    }
  });
  return loaded;
}

function defaultIndex(options: Option[]) {
  const recommended = options.findIndex((option) => option.recommended);
  return Math.max(0, recommended);
}

function ArrangeContent({
  targets,
  onBusyChange,
  onClose,
}: {
  targets: PackageTarget[];
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, Result>>({});
  const loaded = useQuery({
    queryKey: ['shipment-options', targets.map(keyOf)],
    queryFn: () => loadOptions(targets),
    // Pilihan jadwal cepat berubah dan tidak boleh berganti saat operator memilih.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  const rows = targets.map((target) => {
    const key = keyOf(target);
    const entry = loaded.data?.get(key);
    const options = entry && 'options' in entry ? entry.options : [];
    const index = chosen[key] ?? defaultIndex(options);
    return {
      key,
      target,
      options,
      index,
      option: options[index],
      problem: entry && 'error' in entry ? entry.error : undefined,
      unsupported: Boolean(entry && 'options' in entry && !options.length),
      result: results[key],
    };
  });
  const sendable = rows.filter(
    (row) => row.option && (!row.result || row.result.status === 'failed'),
  );
  const finished = Object.keys(results).length > 0;
  const choosable = rows.filter(
    (row) =>
      row.options.some((option) => option.method === 'pickup') &&
      row.options.some((option) => option.method === 'dropoff'),
  );

  const arrange = useMutation({
    async mutationFn() {
      await runAll(sendable, async ({ key, target, option }) => {
        let result: Result = {
          status: 'done',
          message:
            'Pengiriman diatur. Status dan resi diperbarui sekitar satu menit lagi.',
        };
        try {
          await callShipment(target, option);
        } catch (error) {
          result = {
            status:
              error instanceof ShipmentError && !error.uncertain
                ? 'failed'
                : 'uncertain',
            message:
              error instanceof ShipmentError
                ? error.message
                : (failures.uncertain ?? ''),
          };
        }
        setResults((current) => ({ ...current, [key]: result }));
      });
    },
    onMutate: () => onBusyChange(true),
    async onSettled() {
      onBusyChange(false);
      await Promise.all(
        [
          'marketplace-orders',
          'marketplace-order-counts',
          'order-detail',
          'packing-queue',
          'packing-counts',
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
    },
  });

  function chooseAll(method: Option['method']) {
    setChosen((current) => ({
      ...current,
      ...Object.fromEntries(
        choosable.map((row) => {
          const recommended = row.options.findIndex(
            (option) => option.method === method && option.recommended,
          );
          return [
            row.key,
            recommended >= 0
              ? recommended
              : row.options.findIndex((option) => option.method === method),
          ];
        }),
      ),
    }));
  }

  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-5 pt-6">
        <div className="space-y-1 pr-12">
          <SheetTitle className="text-lg">Atur pengiriman</SheetTitle>
          <p className="text-sm text-muted-foreground">
            {orderNumber.format(targets.length)} paket. Perintah ini langsung
            dikirim ke marketplace.
          </p>
        </div>
        {loaded.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            Memuat pilihan pengiriman…
          </p>
        )}
        {loaded.isSuccess && (
          <>
            {choosable.length > 1 && !finished && (
              <div
                role="group"
                aria-label="Pilih cara kirim untuk semua paket"
                className="flex flex-wrap gap-2"
              >
                <Button
                  type="button"
                  variant="outline"
                  disabled={arrange.isPending}
                  onClick={() => chooseAll('pickup')}
                >
                  Semua dijemput
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={arrange.isPending}
                  onClick={() => chooseAll('dropoff')}
                >
                  Semua antar ke counter
                </Button>
              </div>
            )}
            <ul className="divide-y rounded-lg border">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className="space-y-2 p-4 text-sm wrap-anywhere"
                >
                  <div>
                    <p className="font-semibold tabular-nums">
                      {row.target.externalOrderId}
                    </p>
                    <p className="text-muted-foreground">
                      {platformLabels[row.target.platform] ??
                        row.target.platform}{' '}
                      {row.target.storeName}
                    </p>
                    {row.target.item.combinedOrders.length > 0 && (
                      <p className="mt-1">
                        Berlaku juga untuk pesanan yang digabung:{' '}
                        {row.target.item.combinedOrders
                          .map((order) => order.externalOrderId)
                          .join(', ')}
                      </p>
                    )}
                  </div>
                  {row.problem && (
                    <p className="text-danger-foreground">{row.problem}</p>
                  )}
                  {row.unsupported && (
                    <p className="text-danger-foreground">
                      Kurir paket ini meminta data tambahan. Atur pengirimannya
                      di Seller Center.
                    </p>
                  )}
                  {row.option &&
                    (!row.result || row.result.status === 'failed') &&
                    (row.option.method === 'default' ? (
                      <p className="text-muted-foreground">
                        Dijemput atau diantar sesuai pengaturan gudang di Seller
                        Center.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        <Select
                          aria-label={`Cara kirim pesanan ${row.target.externalOrderId}`}
                          className="w-full"
                          disabled={arrange.isPending}
                          value={String(row.index)}
                          options={row.options.map((option, index) => ({
                            value: String(index),
                            label: optionLabel(option),
                          }))}
                          onValueChange={(value: string) =>
                            setChosen((current) => ({
                              ...current,
                              [row.key]: Number(value),
                            }))
                          }
                        />
                        {row.option.address && (
                          <p className="text-xs text-muted-foreground">
                            Alamat jemput: {row.option.address}
                          </p>
                        )}
                      </div>
                    ))}
                  {row.result && (
                    <p
                      role="status"
                      className={
                        row.result.status === 'done'
                          ? 'flex gap-2 text-success-foreground'
                          : 'flex gap-2 text-danger-foreground'
                      }
                    >
                      {row.result.status === 'done' ? (
                        <CircleCheck aria-hidden className="size-5 shrink-0" />
                      ) : (
                        <TriangleAlert
                          aria-hidden
                          className="size-5 shrink-0"
                        />
                      )}
                      {row.result.message}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t p-4">
        <Button
          type="button"
          variant={finished && !sendable.length ? 'default' : 'outline'}
          disabled={arrange.isPending}
          onClick={onClose}
        >
          {finished ? 'Selesai' : 'Batal'}
        </Button>
        {(sendable.length > 0 || arrange.isPending) && (
          <Button
            type="button"
            disabled={arrange.isPending}
            onClick={() => arrange.mutate()}
          >
            <Truck aria-hidden />
            {arrange.isPending
              ? 'Mengirim ke marketplace…'
              : `${finished ? 'Coba lagi' : 'Atur pengiriman'} ${orderNumber.format(sendable.length)} paket`}
          </Button>
        )}
      </div>
    </>
  );
}

export function ArrangeShipmentSheet({
  targets,
  onClose,
}: {
  targets: PackageTarget[] | null;
  onClose: () => void;
}) {
  // Pertahankan isi panel selama animasi tutup berjalan.
  const [shown, setShown] = useState(targets);
  const [busy, setBusy] = useState(false);
  if (targets && targets !== shown) setShown(targets);
  return (
    <Sheet
      open={Boolean(targets)}
      onOpenChange={(open) => !open && !busy && onClose()}
    >
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full gap-0 sm:max-w-lg"
      >
        {shown && (
          <ArrangeContent
            key={shown.map(keyOf).join()}
            targets={shown}
            onBusyChange={setBusy}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
