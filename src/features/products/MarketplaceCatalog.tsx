import { BundleBadge } from '@/components/shared/BundleBadge';
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ListPagination } from '@/components/shared/ListPagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  catalogDate,
  catalogNumber,
  parseCatalogVariants,
  useCatalogStores,
  useCatalogSync,
  type CatalogVariant,
} from './catalog';
import { ProductPhoto } from './ProductPhoto';

const catalogPage = z.object({
  counts: z.record(z.string(), z.number()),
  rows: z.array(
    z.object({
      id: z.string(),
      display_name: z.string(),
      source_status: z.string().nullable(),
      image_url: z.string().nullable(),
      variant_count: z.number(),
      master_count: z.number(),
      bundle_count: z.number().optional(),
      synced_at: z.string(),
    }),
  ),
});
type CatalogRow = z.infer<typeof catalogPage>['rows'][number];

const statusTabs = {
  shopee: [
    ['live', 'Live'],
    ['action', 'Perlu Tindakan'],
    ['review', 'Sedang Ditinjau Shopee'],
    ['inactive', 'Belum Ditampilkan'],
  ],
  tiktok: [
    ['live', 'Aktif'],
    ['review', 'Sedang ditinjau'],
    ['action', 'Perlu tindak lanjut'],
    ['inactive', 'Nonaktif'],
    ['draft', 'Draf'],
    ['deleted', 'Dihapus'],
  ],
};
type AddToMaster = (
  productId: string,
  name: string,
  variant: CatalogVariant,
) => void;
const pageSize = 20;
const storesPerPage = 5;

export function CatalogVariantRows({
  productId,
  variants,
  onAdd,
}: {
  productId: string;
  variants: CatalogVariant[];
  onAdd?: (variant: CatalogVariant) => void;
}) {
  const master = useQuery({
    queryKey: ['catalog-master-skus', productId],
    enabled: variants.some((variant) => variant.sku),
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_catalog_variant_status', { p_product_id: productId })
        .abortSignal(signal);
      if (error) throw error;
      return new Map(data.map((row) => [row.sku, row.is_bundle]));
    },
  });
  if (!variants.length)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Belum ada data varian.
      </p>
    );

  return (
    <ul className="divide-y rounded-xl border bg-muted">
      {variants.map((variant) => (
        <li
          key={variant.id}
          className="flex flex-wrap items-center gap-3 p-3 sm:px-4"
        >
          <ProductPhoto key={variant.imageUrl} url={variant.imageUrl} />
          <div className="min-w-32 flex-1 space-y-1 text-sm wrap-anywhere">
            {variant.sku && master.data?.get(variant.sku.trim()) && (
              <BundleBadge />
            )}
            <p className="font-medium">{variant.name ?? 'Varian standar'}</p>
            <p className="text-muted-foreground">
              {variant.sku ? (
                <>
                  SKU <strong className="text-foreground">{variant.sku}</strong>
                </>
              ) : (
                'SKU belum diisi'
              )}
            </p>
          </div>
          <span className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">
            {variant.sku && !master.data
              ? master.isError
                ? 'Status master gagal dimuat'
                : 'Memeriksa status master'
              : master.data?.has(variant.sku?.trim() ?? '')
                ? 'Sudah jadi master'
                : 'Belum jadi master'}
          </span>
          {variant.price && (
            <p className="text-sm whitespace-nowrap tabular-nums">
              {variant.currency ? `${variant.currency} ` : ''}
              {catalogNumber.format(Number(variant.price))}
            </p>
          )}
          {variant.stock !== null && (
            <p className="text-sm text-muted-foreground">
              Stok marketplace {catalogNumber.format(variant.stock)}
            </p>
          )}
          {variant.sku &&
            onAdd &&
            master.data &&
            !master.data.has(variant.sku.trim()) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onAdd(variant)}
              >
                Tambah ke master
              </Button>
            )}
        </li>
      ))}
    </ul>
  );
}

function CatalogVariants({
  storeId,
  product,
  onAdd,
}: {
  storeId: string;
  product: CatalogRow;
  onAdd: AddToMaster;
}) {
  const variants = useQuery({
    queryKey: ['catalog', storeId, 'variants', product.id],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_catalog_products')
        .select('variants')
        .eq('id', product.id)
        .eq('store_id', storeId)
        .abortSignal(signal)
        .single();
      if (error) throw error;
      return parseCatalogVariants(data.variants);
    },
  });
  if (variants.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat varian…
      </p>
    );
  if (variants.isError)
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() => void variants.refetch()}
      >
        Gagal memuat varian. Coba lagi
      </Button>
    );
  return (
    <CatalogVariantRows
      productId={product.id}
      variants={variants.data}
      onAdd={(variant) => onAdd(product.id, product.display_name, variant)}
    />
  );
}

function CatalogRowItem({
  storeId,
  product,
  checked,
  selectionFull,
  onCheck,
  onAdd,
}: {
  storeId: string;
  product: CatalogRow;
  checked: boolean;
  selectionFull: boolean;
  onCheck(): void;
  onAdd: AddToMaster;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [params] = useSearchParams();
  const detailScope = params.get('store') === 'all' ? '?store=all' : '';
  return (
    <li className="p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3">
        <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
          <input
            aria-label={`Pilih ${product.display_name}`}
            type="checkbox"
            className="size-5 accent-primary"
            checked={checked}
            disabled={selectionFull && !checked}
            onChange={onCheck}
          />
        </label>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          className="group flex min-h-14 min-w-24 flex-1 items-center gap-3 rounded-md py-1 text-left focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpen((previous) => !previous)}
        >
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-aria-expanded:rotate-0 motion-reduce:transition-none"
          />
          <ProductPhoto key={product.image_url} url={product.image_url} />
          <span className="min-w-0 space-y-1 wrap-anywhere">
            {Boolean(product.bundle_count) && (
              <BundleBadge
                count={
                  product.bundle_count === product.variant_count
                    ? undefined
                    : product.bundle_count
                }
              />
            )}
            <span className="block font-semibold">{product.display_name}</span>
            <span className="block text-sm font-medium text-accent-foreground">
              {product.master_count === 0
                ? 'Belum jadi master'
                : product.master_count === product.variant_count
                  ? 'Sudah jadi master'
                  : product.master_count +
                    ' dari ' +
                    product.variant_count +
                    ' varian sudah jadi master'}
            </span>
            <span className="block text-sm text-muted-foreground">
              {catalogNumber.format(product.variant_count)} varian
              {product.source_status ? ` · ${product.source_status}` : ''}
            </span>
          </span>
        </button>
        <Button asChild variant="outline">
          <Link
            to={`/products/marketplace/${product.id}${detailScope}`}
            aria-label={`Detail ${product.display_name}`}
          >
            Detail
          </Link>
        </Button>
      </div>
      <div id={panelId} hidden={!open} className="mt-3">
        {open && (
          <CatalogVariants storeId={storeId} product={product} onAdd={onAdd} />
        )}
      </div>
    </li>
  );
}

function StoreCatalog({
  platform,
  storeId,
  search,
  onAdd,
}: {
  platform: keyof typeof statusTabs;
  storeId: string;
  search: string;
  onAdd: AddToMaster;
}) {
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [process, setProcess] = useState(false);
  const convert = useMutation({
    async mutationFn() {
      const { data, error } = await getSupabaseClient().rpc(
        'convert_catalog_to_master',
        {
          p_store_id: storeId,
          p_product_ids: selected,
          p_process_in_warehouse: process,
        },
      );
      if (error) throw error;
      return z.object({ created: z.number(), skipped: z.number() }).parse(data);
    },
    async onSuccess({ created, skipped }) {
      setConfirm(false);
      setSelected([]);
      toast.success(
        created + ' SKU master ditambahkan. ' + skipped + ' varian dilewati.',
      );
      await client.invalidateQueries();
    },
    onError: () =>
      toast.error('Konversi gagal. Periksa pilihan produk dan coba lagi.'),
  });
  const { status, sync } = useCatalogSync(storeId, () => setSelected([]));
  const products = useQuery({
    queryKey: ['catalog', storeId, search, filter, page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_catalog_page', {
          p_status: filter,
          p_store_id: storeId,
          p_search: search,
          p_offset: page * pageSize,
        })
        .abortSignal(signal);
      if (error) throw error;
      return catalogPage.parse(data);
    },
  });
  const counts = products.data?.counts;
  const total = counts
    ? Object.values(counts).reduce((sum, value) => sum + value, 0)
    : undefined;
  const tabs = [['all', 'Semua'], ...statusTabs[platform]];
  if (counts?.unknown || filter === 'unknown')
    tabs.push(['unknown', 'Belum diketahui']);
  return (
    <div className="space-y-4">
      <nav
        aria-label="Status produk"
        className="flex flex-wrap gap-x-3 border-b"
      >
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            className={cn(
              'min-h-11 cursor-pointer border-b-2 px-2 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring',
              filter === key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => {
              setFilter(key);
              setPage(0);
              setSelected([]);
            }}
          >
            {label}
            {counts &&
              ' (' +
                catalogNumber.format(
                  key === 'all' ? (total ?? 0) : (counts[key] ?? 0),
                ) +
                ')'}
          </button>
        ))}
      </nav>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={sync.isPending}
          onClick={() => sync.mutate(undefined)}
        >
          <RefreshCw aria-hidden /> Sinkronkan semua produk toko
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={sync.isPending || !selected.length}
          onClick={() => sync.mutate(selected)}
        >
          Sinkronkan pilihan
          {selected.length ? ` (${catalogNumber.format(selected.length)})` : ''}
        </Button>
        <Button
          disabled={!selected.length || sync.isPending || convert.isPending}
          onClick={() => {
            setProcess(false);
            setConfirm(true);
          }}
        >
          Jadikan master{selected.length > 0 && ' (' + selected.length + ')'}
        </Button>
      </div>
      <Sheet
        open={confirm}
        onOpenChange={(open) => {
          if (!convert.isPending) setConfirm(open);
        }}
      >
        <SheetContent
          side="bottom"
          className="mx-auto max-w-lg rounded-t-xl p-6"
          aria-describedby="conversion-info"
        >
          <SheetTitle>
            Jadikan {selected.length} produk sebagai master?
          </SheetTitle>
          <p id="conversion-info">
            Setiap SKU varian yang valid menjadi satu produk master. SKU kosong,
            tidak valid, atau sudah terdaftar dilewati. Produk master yang ada
            tetap utuh.
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={process}
              disabled={convert.isPending}
              onChange={(event) => setProcess(event.target.checked)}
            />
            Aktifkan Diproses gudang untuk SKU baru
          </label>
          <p className="text-sm text-muted-foreground">
            {process
              ? 'Pesanan dengan SKU baru akan muncul di Daftar Pesanan dan Dasbor.'
              : 'SKU baru akan berstatus Nonaktif sampai diaktifkan di Produk Master.'}
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              variant="outline"
              disabled={convert.isPending}
              onClick={() => setConfirm(false)}
            >
              Batal
            </Button>
            <Button
              disabled={convert.isPending}
              onClick={() => convert.mutate()}
            >
              {convert.isPending ? 'Menyimpan...' : 'Tambahkan ke master'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      {status.isError && (
        <p role="status" className="text-sm text-muted-foreground">
          Status sinkronisasi gagal dimuat.
        </p>
      )}
      {status.data && (
        <p role="status" className="text-sm text-muted-foreground">
          {status.data.pending > 0 &&
            `${catalogNumber.format(status.data.pending)} pekerjaan menunggu atau sedang diproses. `}
          {status.data.failed > 0 &&
            `${catalogNumber.format(status.data.failed)} pekerjaan gagal. `}
          {status.data.last_synced_at
            ? `Produk terakhir diperbarui ${catalogDate.format(new Date(status.data.last_synced_at))} WIB.`
            : 'Belum ada produk yang tersinkron.'}
        </p>
      )}
      {products.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat katalog…
        </p>
      )}
      {products.isError && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void products.refetch()}
        >
          Katalog gagal dimuat. Coba lagi
        </Button>
      )}
      {products.isSuccess && !products.data.rows.length && (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {search || filter !== 'all'
            ? 'Tidak ada produk yang cocok.'
            : 'Katalog toko masih kosong.'}
        </p>
      )}
      {products.data && products.data.rows.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {products.data.rows.slice(0, pageSize).map((product) => (
            <CatalogRowItem
              key={product.id}
              storeId={storeId}
              product={product}
              checked={selected.includes(product.id)}
              selectionFull={selected.length >= 50}
              onCheck={() =>
                setSelected((previous) =>
                  previous.includes(product.id)
                    ? previous.filter((id) => id !== product.id)
                    : previous.length < 50
                      ? [...previous, product.id]
                      : previous,
                )
              }
              onAdd={onAdd}
            />
          ))}
        </ul>
      )}
      {products.isSuccess && (
        <ListPagination
          page={page}
          pageSize={pageSize}
          total={filter === 'all' ? total : (counts?.[filter] ?? 0)}
          unit="produk"
          onPage={setPage}
          hasNext={products.data.rows.length > pageSize}
        />
      )}
    </div>
  );
}

export function MarketplaceCatalog({ onAdd }: { onAdd: AddToMaster }) {
  const [params, setParams] = useSearchParams();
  const selection = params.get('store');
  const allStores = selection === 'all';
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [storePage, setStorePage] = useState(0);
  const stores = useCatalogStores();
  const store =
    stores.data?.find(({ id }) => selection === id) ?? stores.data?.[0];
  if (stores.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat toko…
      </p>
    );
  if (stores.isError)
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() => void stores.refetch()}
      >
        Daftar toko gagal dimuat. Coba lagi
      </Button>
    );
  if (!store)
    return (
      <Button asChild variant="outline">
        <Link to="/marketplace-stores">Hubungkan toko marketplace</Link>
      </Button>
    );

  const totalStorePages = Math.ceil(stores.data.length / storesPerPage);
  const currentStorePage = Math.min(storePage, totalStorePages - 1);
  const firstStore = currentStorePage * storesPerPage;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="catalog-store">Toko marketplace</Label>
        <Select
          id="catalog-store"
          className="w-full sm:w-72"
          value={allStores ? 'all' : store.id}
          onValueChange={(value) => {
            setStorePage(0);
            setParams({ store: value }, { replace: true });
          }}
          options={[
            { value: 'all', label: 'Semua toko' },
            ...stores.data.map((item) => ({
              value: item.id,
              label: `${item.platform === 'shopee' ? 'Shopee' : 'TikTok Shop'} · ${item.display_name}`,
            })),
          ]}
        />
      </div>
      <form
        role="search"
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(input.trim());
          setStorePage(0);
        }}
      >
        <div className="min-w-36 flex-1 space-y-2">
          <Label htmlFor="catalog-search">Nama produk atau SKU varian</Label>
          <Input
            id="catalog-search"
            type="search"
            value={input}
            maxLength={120}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden /> Cari
        </Button>
      </form>
      {allStores ? (
        <div className="space-y-6">
          {stores.data
            .slice(firstStore, firstStore + storesPerPage)
            .map((item) => (
              <section
                key={item.id}
                aria-labelledby={`catalog-store-${item.id}`}
                className="space-y-3 border-t pt-4"
              >
                <h2
                  id={`catalog-store-${item.id}`}
                  className="font-semibold wrap-anywhere"
                >
                  {item.platform === 'shopee' ? 'Shopee' : 'TikTok Shop'} ·{' '}
                  {item.display_name}
                </h2>
                <StoreCatalog
                  key={search}
                  platform={item.platform === 'shopee' ? 'shopee' : 'tiktok'}
                  storeId={item.id}
                  search={search}
                  onAdd={onAdd}
                />
              </section>
            ))}
          {totalStorePages > 1 && (
            <nav
              aria-label="Halaman toko marketplace"
              className="flex flex-wrap items-center gap-2"
            >
              <Button
                type="button"
                variant="outline"
                disabled={currentStorePage === 0}
                onClick={() => setStorePage(currentStorePage - 1)}
              >
                Toko sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={currentStorePage + 1 >= totalStorePages}
                onClick={() => setStorePage(currentStorePage + 1)}
              >
                Toko berikutnya
              </Button>
              <span className="text-sm text-muted-foreground">
                Halaman {catalogNumber.format(currentStorePage + 1)} dari{' '}
                {catalogNumber.format(totalStorePages)}
              </span>
            </nav>
          )}
        </div>
      ) : (
        <StoreCatalog
          key={`${store.id}:${search}`}
          platform={store.platform === 'shopee' ? 'shopee' : 'tiktok'}
          storeId={store.id}
          search={search}
          onAdd={onAdd}
        />
      )}
    </div>
  );
}
