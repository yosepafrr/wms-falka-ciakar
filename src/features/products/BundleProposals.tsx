import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { platformName } from '@/features/packing/packing-format';
import { stockDate } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { ProductPhoto } from './ProductPhoto';

const componentsSchema = z.array(
  z.object({
    sku: z.string().nullish(),
    name: z.string(),
    quantity: z.number().int(),
  }),
);

export function useBundleProposals() {
  return useQuery({
    queryKey: ['bundle-proposals'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_bundle_proposals')
        .abortSignal(signal);
      if (error) throw new Error('Could not read bundle proposals.');
      return data.map((proposal) => ({
        ...proposal,
        components: componentsSchema.parse(proposal.components),
        current: componentsSchema.nullable().parse(proposal.current_components),
      }));
    },
    refetchInterval: 30_000,
  });
}
type Proposal = NonNullable<
  ReturnType<typeof useBundleProposals>['data']
>[number];

function reviewError(message: string) {
  if (message.includes('already used'))
    return 'SKU paket ini sudah dipakai produk lain di Produk Master. Tolak usulan dan minta seller mengganti SKU-nya.';
  if (message.includes('Warehouse product'))
    return 'Salah satu barang gudang di paket ini sudah nonaktif. Aktifkan dulu, atau tolak usulannya.';
  if (message.includes('not found'))
    return 'Usulan ini sudah diproses atau dibatalkan seller.';
  return 'Keputusan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function ProposalCard({ proposal }: { proposal: Proposal }) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const review = useMutation({
    async mutationFn(approve: boolean) {
      const { error } = await getSupabaseClient().rpc(
        'review_bundle_proposal',
        {
          p_id: proposal.id,
          p_approve: approve,
          ...(approve ? {} : { p_note: note.trim() }),
        },
      );
      if (error) throw new Error(reviewError(error.message));
    },
    onSuccess(_, approve) {
      toast.success(
        approve ? `Paket ${proposal.sku} disetujui.` : 'Usulan ditolak.',
      );
    },
    onError(error) {
      toast.error(error.message);
    },
    async onSettled() {
      await Promise.all(
        [
          'bundle-proposals',
          'master-products',
          'unmatched-skus',
          'marketplace-orders',
          'order-detail',
          'packing-queue',
          'production-board',
          'sewing-queue',
          'stock-levels',
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  const reasonId = `reject-${proposal.id}`;

  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center gap-3">
        <ProductPhoto key={proposal.image_url} url={proposal.image_url} />
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{proposal.product_name}</p>
          <p className="text-sm text-muted-foreground">
            SKU {proposal.sku} · {platformName(proposal.platform)} ·{' '}
            {proposal.store_name}
          </p>
          <p className="text-sm text-muted-foreground">
            Diusulkan {proposal.seller_name ?? 'seller'} ·{' '}
            {stockDate.format(new Date(proposal.proposed_at))}
          </p>
        </div>
      </div>
      <ul className="divide-y rounded-xl border bg-muted text-sm">
        {proposal.components.map((item) => (
          <li
            key={item.sku ?? item.name}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 wrap-anywhere"
          >
            <div className="min-w-40 flex-1">
              <p className="font-medium">{item.name}</p>
              {item.sku && (
                <p className="text-muted-foreground">SKU {item.sku}</p>
              )}
            </div>
            <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
              {item.sku ? 'Barang gudang' : 'Dari seller'}
            </span>
            <b className="tabular-nums">×{item.quantity}</b>
          </li>
        ))}
      </ul>
      {proposal.current && (
        <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground wrap-anywhere">
          Mengganti isi sekarang:{' '}
          {proposal.current
            .map((item) => `${item.name} ×${item.quantity}`)
            .join(' · ')}
          . Pesanan yang belum dipacking ikut berubah.
        </p>
      )}
      {rejecting ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (note.trim()) review.mutate(false);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={reasonId}>Alasan penolakan untuk seller</Label>
            <Input
              id={reasonId}
              autoFocus
              value={note}
              maxLength={500}
              placeholder="Misalnya: celana seharusnya nomor 33"
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!note.trim() || review.isPending}>
              Kirim penolakan
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={review.isPending}
              onClick={() => setRejecting(false)}
            >
              Batal
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={review.isPending}
            onClick={() => review.mutate(true)}
          >
            <Check aria-hidden />
            {review.isPending ? 'Menyimpan…' : 'Setujui'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={review.isPending}
            onClick={() => setRejecting(true)}
          >
            Tolak
          </Button>
        </div>
      )}
    </li>
  );
}

/** Isi paket campuran yang diusulkan seller dan menunggu keputusan Owner. */
export function BundleProposals() {
  const proposals = useBundleProposals();
  return (
    <>
      {proposals.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat usulan…
        </p>
      )}
      {proposals.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Usulan gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void proposals.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {proposals.data?.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Tidak ada usulan yang menunggu.
        </p>
      )}
      <ul className="space-y-3">
        {proposals.data?.map((proposal) => (
          <ProposalCard key={proposal.id} proposal={proposal} />
        ))}
      </ul>
    </>
  );
}
