import { useState } from 'react';
import { PackageOpen, UserRoundCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { platformName } from '@/features/packing/packing-format';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockNumber } from '@/features/stock/stock-format';
import { cn } from '@/lib/utils';
import { BundleProposalForm } from './BundleProposalForm';
import {
  canDecide,
  catalogPageSize,
  useCatalogChange,
  useSellerCatalog,
  type CatalogProduct,
  type CatalogVariant,
  type CatalogView,
} from './seller-catalog';

const views: { value: CatalogView; label: string; empty: string }[] = [
  {
    value: 'open',
    label: 'Perlu ditentukan',
    empty: 'Semua produk di toko Anda sudah dikenali gudang.',
  },
  {
    value: 'proposed',
    label: 'Menunggu persetujuan',
    empty: 'Tidak ada usulan isi paket yang menunggu.',
  },
  {
    value: 'own',
    label: 'Produk saya',
    empty: 'Belum ada produk yang ditandai milik Anda.',
  },
  {
    value: 'all',
    label: 'Semua',
    empty: 'Katalog toko belum disinkronkan. Hubungi gudang.',
  },
];
const previewSize = 5;

function badge(variant: CatalogVariant): [string, string] {
  switch (variant.state) {
    case 'warehouse':
      return [
        variant.ownBundle ? 'Paket disetujui' : 'Produk gudang',
        'bg-success text-success-foreground',
      ];
    case 'own':
      return [
        variant.masterSeller ? 'Barang seller' : 'Produk Anda',
        'bg-accent text-accent-foreground',
      ];
    case 'inactive':
      return ['Nonaktif', 'bg-muted text-muted-foreground'];
    case 'proposed':
      return ['Menunggu persetujuan', 'bg-warning text-warning-foreground'];
    case 'rejected':
      return ['Usulan ditolak', 'bg-danger text-danger-foreground'];
    case 'empty':
      return ['SKU belum diisi', 'bg-danger text-danger-foreground'];
    case 'similar':
      return ['Beda penulisan', 'bg-warning text-warning-foreground'];
    default:
      return ['Belum ditentukan', 'bg-warning text-warning-foreground'];
  }
}

function VariantRow({
  product,
  variant,
}: {
  product: CatalogProduct;
  variant: CatalogVariant;
}) {
  const [proposing, setProposing] = useState(false);
  const change = useCatalogChange();
  const [label, tone] = badge(variant);
  const { sku } = variant;
  const name = `${product.product_name} ${variant.name ?? ''}`.trim();
  const options = {
    onError: (error: Error) => {
      toast.error(error.message);
    },
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm wrap-anywhere">
      <div className="min-w-40 flex-1 space-y-0.5">
        <p className="font-medium">{variant.name ?? 'Varian standar'}</p>
        {sku && <p className="text-muted-foreground">SKU {sku}</p>}
        {variant.state === 'empty' && (
          <p className="text-muted-foreground">
            Isi SKU-nya di marketplace dulu.
          </p>
        )}
        {variant.suggestedSku && (
          <p className="text-muted-foreground">
            Kalau ini produk gudang, ganti SKU-nya di marketplace menjadi{' '}
            <b className="text-foreground">{variant.suggestedSku}</b>.
          </p>
        )}
        {variant.components &&
          (variant.state === 'proposed' || variant.ownBundle) && (
            <p>
              <span className="text-muted-foreground">
                {variant.reviewNote ? 'Isi yang diusulkan:' : 'Isi paket:'}
              </span>{' '}
              {variant.components
                .map(
                  (item) =>
                    `${item.name} ×${stockNumber.format(item.quantity)}`,
                )
                .join(' · ')}
            </p>
          )}
        {variant.reviewNote && (
          <p className="text-danger-foreground">
            Usulan terakhir ditolak: {variant.reviewNote}
          </p>
        )}
      </div>
      <span className={cn('rounded-md px-2 py-0.5 font-medium', tone)}>
        {label}
      </span>
      {sku && !proposing && (
        <div className="flex w-full flex-wrap gap-2 lg:w-auto">
          {canDecide(variant) && (
            <Button
              type="button"
              variant="outline"
              disabled={change.isPending}
              aria-label={`Produk saya sendiri: ${name}`}
              onClick={() =>
                change.mutate(
                  {
                    kind: 'mark',
                    storeId: product.store_id,
                    skus: [sku],
                    own: true,
                  },
                  options,
                )
              }
            >
              <UserRoundCheck aria-hidden />
              Produk saya sendiri
            </Button>
          )}
          {(canDecide(variant) ||
            variant.state === 'proposed' ||
            variant.ownBundle) && (
            <Button
              type="button"
              variant="outline"
              disabled={change.isPending}
              aria-label={`Isi paket: ${name}`}
              onClick={() => setProposing(true)}
            >
              <PackageOpen aria-hidden />
              {canDecide(variant)
                ? 'Paket dengan barang gudang'
                : variant.state === 'proposed'
                  ? 'Ubah usulan'
                  : 'Usulkan perubahan'}
            </Button>
          )}
          {variant.proposalId && (
            <Button
              type="button"
              variant="ghost"
              disabled={change.isPending}
              onClick={() =>
                change.mutate(
                  { kind: 'withdraw', proposalId: variant.proposalId! },
                  options,
                )
              }
            >
              Batalkan usulan
            </Button>
          )}
          {variant.state === 'own' && !variant.masterSeller && (
            <Button
              type="button"
              variant="ghost"
              disabled={change.isPending}
              aria-label={`Hapus tanda: ${name}`}
              onClick={() =>
                change.mutate(
                  {
                    kind: 'mark',
                    storeId: product.store_id,
                    skus: [sku],
                    own: false,
                  },
                  options,
                )
              }
            >
              Hapus tanda
            </Button>
          )}
        </div>
      )}
      {sku && proposing && (
        <BundleProposalForm
          storeId={product.store_id}
          sku={sku}
          variant={variant}
          onClose={() => setProposing(false)}
        />
      )}
    </li>
  );
}

function ProductCard({ product }: { product: CatalogProduct }) {
  const [expanded, setExpanded] = useState(false);
  const change = useCatalogChange();
  const undecided = [
    ...new Set(
      product.variants.flatMap((variant) =>
        canDecide(variant) && variant.sku ? [variant.sku] : [],
      ),
    ),
  ];
  const variants = expanded
    ? product.variants
    : product.variants.slice(0, previewSize);
  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <ProductPhoto key={product.image_url} url={product.image_url} />
        <div className="min-w-40 flex-1 wrap-anywhere">
          <p className="font-semibold">{product.product_name}</p>
          <p className="text-sm text-muted-foreground">
            {platformName(product.platform)} · {product.store_name}
          </p>
        </div>
        {undecided.length > 1 && (
          <Button
            type="button"
            disabled={change.isPending}
            onClick={() =>
              change.mutate(
                {
                  kind: 'mark',
                  storeId: product.store_id,
                  skus: undecided,
                  own: true,
                },
                { onError: (error) => toast.error(error.message) },
              )
            }
          >
            <UserRoundCheck aria-hidden />
            Semua varian produk saya
          </Button>
        )}
      </div>
      <ul className="divide-y rounded-xl border bg-muted">
        {variants.map((variant) => (
          <VariantRow key={variant.id} product={product} variant={variant} />
        ))}
      </ul>
      {product.variants.length > previewSize && (
        <Button
          type="button"
          variant="outline"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? 'Tampilkan lebih sedikit'
            : `Tampilkan semua ${stockNumber.format(product.variants.length)} varian`}
        </Button>
      )}
    </li>
  );
}

export function SellerProductsPage() {
  const [view, setView] = useState<CatalogView>('open');
  const [page, setPage] = useState(0);
  const catalog = useSellerCatalog(view, page);
  const rows = catalog.data?.slice(0, catalogPageSize) ?? [];
  const hasNext = (catalog.data?.length ?? 0) > catalogPageSize;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Produk Saya</h1>
        <p className="text-sm text-muted-foreground">
          Beri tahu gudang mana produk milik Anda, dan apa isi paket yang
          mencampur barang gudang dengan barang Anda.
        </p>
      </div>
      <nav aria-label="Tampilan produk" className="flex flex-wrap gap-2">
        {views.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant={view === option.value ? 'default' : 'outline'}
            aria-pressed={view === option.value}
            onClick={() => {
              setView(option.value);
              setPage(0);
            }}
          >
            {option.label}
          </Button>
        ))}
      </nav>
      {catalog.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat produk…
        </p>
      )}
      {catalog.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Produk gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void catalog.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {catalog.isSuccess && rows.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {views.find(({ value }) => value === view)?.empty}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <p role="status" className="font-semibold">
            {stockNumber.format(rows[0].total_variants)} varian
          </p>
          <ul className="space-y-3">
            {rows.map((product) => (
              <ProductCard key={product.product_id} product={product} />
            ))}
          </ul>
        </>
      )}
      {(page > 0 || hasNext) && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Sebelumnya
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!hasNext}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya
          </Button>
        </div>
      )}
    </div>
  );
}
