import { BundleBadge } from '@/components/shared/BundleBadge';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { ListPagination } from '@/components/shared/ListPagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Select } from '@/components/ui/select';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Tables } from '@/lib/supabase/database.types';
import { BundleProposals, useBundleProposals } from './BundleProposals';
import { ProductExcelImport } from './ProductExcelImport';
import { MarketplaceCatalog } from './MarketplaceCatalog';
import { MasterProductPicker } from './MasterProductPicker';
import { imageSchema, ProductPhoto } from './ProductPhoto';
import { UnmatchedSkus } from './UnmatchedSkus';

type Tab = 'marketplace' | 'master' | 'unmatched' | 'proposals';
const tabs: { value: Tab; label: string; description: string }[] = [
  {
    value: 'marketplace',
    label: 'Produk Marketplace',
    description: 'Katalog Shopee dan TikTok Shop per toko.',
  },
  {
    value: 'master',
    label: 'Produk Master',
    description: 'Aktifkan SKU yang boleh masuk daftar kerja gudang.',
  },
  {
    value: 'unmatched',
    label: 'SKU tidak cocok',
    description:
      'Varian di toko yang SKU-nya kosong atau tidak cocok dengan Produk Master. Pesanannya tidak masuk antrian gudang.',
  },
  {
    value: 'proposals',
    label: 'Usulan paket',
    description:
      'Isi paket dari seller yang mencampur barang gudang dengan barang miliknya. Isinya berlaku setelah disetujui.',
  },
];
type SearchField = 'display_name' | 'sku';
type Component = { sku: string; quantity: number };
type MasterProduct = Tables<'master_products'> & {
  components: { component_sku: string; quantity: number }[];
};
const pageSize = 20;
const productSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, 'SKU wajib diisi.')
    .max(500, 'SKU maksimal 500 karakter.'),
  display_name: z
    .string()
    .trim()
    .min(1, 'Nama produk wajib diisi.')
    .max(500, 'Nama maksimal 500 karakter.'),
  image_url: z.union([imageSchema, z.literal('')], {
    error: 'Masukkan URL gambar HTTPS yang valid.',
  }),
  process_in_warehouse: z.boolean(),
  supplied_by_seller: z.boolean().default(false),
});

type ProductForm = z.infer<typeof productSchema>;
type Draft = {
  key: string;
  product: ProductForm;
  existingSku?: string;
  components?: Component[];
};
const emptyProduct: ProductForm = {
  sku: '',
  display_name: '',
  image_url: '',
  process_in_warehouse: false,
  supplied_by_seller: false,
};

const componentsSchema = z
  .array(
    z.object({
      sku: z.string(),
      quantity: z.coerce
        .number({ error: 'Jumlah komponen harus berupa angka.' })
        .int('Jumlah komponen harus bilangan bulat.')
        .min(1, 'Jumlah komponen minimal 1.')
        .max(100, 'Jumlah komponen maksimal 100.'),
    }),
  )
  .max(20, 'Satu paket maksimal 20 komponen.');

function sameComponents(first: Component[], second: Component[]) {
  return (
    first.length === second.length &&
    first.every((entry) =>
      second.some(
        (other) => other.sku === entry.sku && other.quantity === entry.quantity,
      ),
    )
  );
}

function componentError(message: string) {
  if (message.includes('another bundle'))
    return 'Komponen tidak boleh berupa paket lain. Pilih barang satuannya.';
  if (message.includes('cannot become a bundle'))
    return 'SKU ini sudah menjadi komponen paket lain atau ditandai Barang seller, jadi tidak bisa dijadikan paket.';
  if (message.includes('not found'))
    return 'Salah satu komponen tidak lagi ada di Produk Master.';
  return 'Data produk tersimpan, tetapi isi paket gagal disimpan. Coba lagi.';
}

function MasterEditor({
  draft,
  onClose,
}: {
  draft: Draft;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [product, setProduct] = useState(draft.product);
  const [components, setComponents] = useState(
    (draft.components ?? []).map(({ sku, quantity }) => ({
      sku,
      quantity: String(quantity),
    })),
  );
  const [validation, setValidation] = useState<string>();
  const firstField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    firstField.current?.focus();
  }, []);
  const save = useMutation({
    async mutationFn({
      product: value,
      components: bundle,
    }: {
      product: ProductForm;
      components: Component[];
    }) {
      const { error } = await getSupabaseClient().rpc('save_master_product', {
        p_original_sku: draft.existingSku ?? null,
        p_sku: value.sku,
        p_display_name: value.display_name,
        p_image_url: value.image_url || null,
        p_process_in_warehouse: value.process_in_warehouse,
        p_supplied_by_seller: value.supplied_by_seller,
        p_components: sameComponents(bundle, draft.components ?? [])
          ? null
          : bundle,
      });
      if (error?.code === '23503')
        throw new Error(
          'SKU dipakai dalam koreksi isi paket pesanan dan belum bisa diubah.',
        );
      if (error?.code === '23505')
        throw new Error(
          'SKU sudah ada di Produk Master. Buka produk tersebut untuk mengubahnya.',
        );
      if (error?.message.includes('bundle component'))
        throw new Error(
          'Produk ini dipakai di dalam paket, jadi harus Diproses gudang atau Barang seller.',
        );
      if (error?.message.includes('cannot be a bundle'))
        throw new Error('SKU paket tidak bisa ditandai Barang seller.');
      if (error?.message.includes('warehouse stock'))
        throw new Error(
          'Produk ini masih punya stok atau produksi di gudang, jadi belum bisa ditandai Barang seller.',
        );
      if (error?.code === '23514')
        throw new Error(componentError(error.message));
      if (error)
        throw new Error(
          'Produk gagal disimpan. Periksa koneksi dan akses Anda, lalu coba lagi.',
        );
    },
    async onSuccess() {
      await refreshMasterData(queryClient);
      toast.success('Produk master disimpan.');
      onClose();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = productSchema.safeParse(product);
    const bundle = componentsSchema.safeParse(components);
    setValidation(
      result.error?.issues[0]?.message ?? bundle.error?.issues[0]?.message,
    );
    if (result.success && bundle.success)
      save.mutate({ product: result.data, components: bundle.data });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-2xl border bg-card p-5"
    >
      <h2 className="font-semibold">
        {draft.existingSku ? 'Ubah produk master' : 'Tambah produk master'}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="product-sku">SKU</Label>
          {draft.existingSku &&
            product.sku.trim().toLowerCase() !==
              draft.existingSku.toLowerCase() && (
              <p className="text-sm text-muted-foreground">
                Pesanan dan varian marketplace dengan SKU lama tidak lagi cocok
                dengan produk ini.
              </p>
            )}
          <Input
            id="product-sku"
            ref={firstField}
            value={product.sku}
            onChange={(event) =>
              setProduct({ ...product, sku: event.target.value })
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-name">Nama produk</Label>
          <Input
            id="product-name"
            value={product.display_name}
            onChange={(event) =>
              setProduct({ ...product, display_name: event.target.value })
            }
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="product-image">URL gambar (opsional)</Label>
          <Input
            id="product-image"
            type="url"
            value={product.image_url}
            onChange={(event) =>
              setProduct({ ...product, image_url: event.target.value })
            }
          />
        </div>
      </div>
      <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={product.process_in_warehouse}
          onChange={(event) =>
            setProduct({
              ...product,
              process_in_warehouse: event.target.checked,
              supplied_by_seller: false,
            })
          }
        />
        Diproses gudang
      </label>
      <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-primary"
          checked={product.supplied_by_seller}
          onChange={(event) =>
            setProduct({
              ...product,
              supplied_by_seller: event.target.checked,
              process_in_warehouse: false,
            })
          }
        />
        <span>
          <span className="block font-medium">Barang seller</span>
          <span className="block text-muted-foreground">
            Seller mengirimnya ke gudang untuk digabung saat packing.
          </span>
        </span>
      </label>
      {draft.existingSku && (
        <fieldset className="space-y-3 rounded-xl border p-4">
          <legend className="px-1 text-sm font-semibold">Isi paket</legend>
          <p className="text-sm text-muted-foreground">
            Isi hanya untuk SKU paket, misalnya 3 in 1. Stok, packing, dan
            produksi akan dihitung per komponen. Barang seller boleh dimasukkan.
          </p>
          {components.length > 0 && (
            <ul className="space-y-2">
              {components.map((component, index) => (
                <li key={component.sku} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">
                    {component.sku}
                  </span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    className="w-20"
                    aria-label={`Jumlah ${component.sku} per paket`}
                    value={component.quantity}
                    onChange={(event) =>
                      setComponents(
                        components.map((entry, position) =>
                          position === index
                            ? { ...entry, quantity: event.target.value }
                            : entry,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Hapus ${component.sku} dari paket`}
                    onClick={() =>
                      setComponents(
                        components.filter((_, position) => position !== index),
                      )
                    }
                  >
                    <X aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <MasterProductPicker
            label="Tambah komponen"
            exclude={[
              draft.existingSku,
              ...components.map((component) => component.sku),
            ]}
            onPick={({ sku }) =>
              setComponents([...components, { sku, quantity: '1' }])
            }
          />
        </fieldset>
      )}
      {(validation || save.isError) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation || save.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan produk'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending}
          onClick={onClose}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}

async function refreshMasterData(
  queryClient: ReturnType<typeof useQueryClient>,
) {
  await Promise.all(
    [
      'master-products',
      'catalog',
      'catalog-master-skus',
      'unmatched-skus',
      'marketplace-orders',
      'marketplace-order-counts',
      'dashboard-summary',
      'order-notifications',
      'order-detail',
      'packing-queue',
      'production-board',
      'sewing-queue',
      'stock-levels',
      'seller-goods',
      'seller-catalog',
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
  );
}

export function ProductManagementPage() {
  const [tab, setTab] = useState<Tab>('marketplace');
  const [page, setPage] = useState(0);
  const [input, setInput] = useState('');
  const [field, setField] = useState<SearchField>('sku');
  const [search, setSearch] = useState({
    field: 'sku' as SearchField,
    text: '',
  });
  const [draft, setDraft] = useState<Draft>();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [category, setCategory] = useState<'warehouse' | 'seller'>();
  const batch = useMutation({
    async mutationFn(destination: 'warehouse' | 'seller') {
      const { data, error } = await getSupabaseClient()
        .from('master_products')
        .update({
          process_in_warehouse: destination === 'warehouse',
          supplied_by_seller: destination === 'seller',
        })
        .in('sku', selected)
        .select('sku');
      if (error?.message.includes('cannot be a bundle'))
        throw new Error(
          'SKU paket tidak bisa menjadi Barang seller. Keluarkan paket dari pilihan.',
        );
      if (error?.message.includes('warehouse stock'))
        throw new Error(
          'Ada SKU dengan stok atau produksi gudang. Keluarkan SKU tersebut dari pilihan.',
        );
      if (error)
        throw new Error('Kategori gagal diubah. Periksa akses dan coba lagi.');
      return data.length;
    },
    async onSuccess(updated) {
      if (updated !== selected.length)
        toast.warning(
          updated +
            ' SKU diperbarui. Periksa kembali produk yang sudah berubah atau dihapus.',
        );
      else toast.success('Kategori ' + updated + ' SKU diperbarui.');
      setCategory(undefined);
      setSelected([]);
      await refreshMasterData(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
  const [target, setTarget] = useState<string[]>();
  const remove = useMutation({
    async mutationFn(skus: string[]) {
      const { data, error } = await getSupabaseClient().rpc(
        'delete_master_products',
        { p_skus: skus },
      );
      if (error?.code === 'P0002')
        throw new Error(
          'Pilihan berubah atau akses tidak tersedia. Muat ulang daftar produk.',
        );
      if (error?.code === '23503')
        throw new Error(
          'Penghapusan dibatalkan. Ada SKU yang masih dipakai dalam paket, stok, produksi, atau riwayat pesanan.',
        );
      if (error)
        throw new Error('Produk gagal dihapus. Periksa akses dan coba lagi.');
      return data;
    },
    async onSuccess(deleted, skus) {
      setSelected((previous) => previous.filter((sku) => !skus.includes(sku)));
      setTarget(undefined);

      await refreshMasterData(queryClient);
      toast.success(deleted + ' produk master dihapus.');
    },
    onError: (error) => toast.error(error.message),
  });
  const waiting = useBundleProposals().data?.length ?? 0;
  const first = page * pageSize;
  const pattern = `%${search.text.replace(/[\\%_]/g, '\\$&')}%`;
  const master = useQuery({
    queryKey: ['master-products', search, page],
    enabled: tab === 'master',
    async queryFn({ signal }) {
      const { data, error, count } = await getSupabaseClient()
        .from('master_products')
        .select(
          '*, components:product_components!product_components_bundle_sku_fkey(component_sku, quantity)',
          { count: 'exact' },
        )
        .ilike(search.field, pattern)
        .order('sku')
        .range(first, first + pageSize)
        .abortSignal(signal);
      if (error) throw error;
      return { rows: data, total: count ?? undefined };
    },
  });
  const current = master;
  const count = current.data?.rows.length ?? 0;

  function edit(product: MasterProduct) {
    setSelected([]);
    setDraft({
      key: `edit:${product.sku}`,
      existingSku: product.sku,
      product: { ...product, image_url: product.image_url ?? '' },
      components: product.components.map(({ component_sku, quantity }) => ({
        sku: component_sku,
        quantity,
      })),
    });
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Kelola Produk</h1>
      <nav aria-label="Jenis produk" className="flex flex-wrap gap-2">
        {tabs.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            variant={tab === value ? 'default' : 'outline'}
            aria-pressed={tab === value}
            onClick={() => {
              setSelected([]);
              setTab(value);
              setPage(0);
              setDraft(undefined);
            }}
          >
            {label}
            {value === 'proposals' && waiting > 0 && ` (${waiting})`}
          </Button>
        ))}
      </nav>
      <p className="text-sm text-muted-foreground">
        {tabs.find(({ value }) => value === tab)?.description}
      </p>
      {draft && (
        <MasterEditor
          key={draft.key}
          draft={draft}
          onClose={() => setDraft(undefined)}
        />
      )}
      {tab === 'unmatched' && <UnmatchedSkus />}
      {tab === 'proposals' && <BundleProposals />}
      {tab === 'marketplace' && (
        <MarketplaceCatalog
          onAdd={(id, name, variant) => {
            if (!variant.sku) return;
            setDraft({
              key: `listing:${id}:${variant.id}`,
              product: {
                ...emptyProduct,
                sku: variant.sku,
                display_name: [name, variant.name]
                  .filter(Boolean)
                  .join(' · ')
                  .slice(0, 500),
                image_url: variant.imageUrl ?? '',
              },
            });
          }}
        />
      )}
      {tab === 'master' && (
        <>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              setSelected([]);
              setSearch({ field, text: input.trim() });
              setPage(0);
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="space-y-2">
              <Label htmlFor="product-search-field">Cari berdasarkan</Label>
              <Select<SearchField>
                id="product-search-field"
                value={field}
                onValueChange={setField}
                className="w-40"
                options={[
                  { value: 'sku', label: 'SKU' },
                  { value: 'display_name', label: 'Nama produk' },
                ]}
              />
            </div>
            <div className="min-w-32 flex-1 space-y-2">
              <Label htmlFor="product-search">Kata kunci</Label>
              <Input
                id="product-search"
                type="search"
                value={input}
                maxLength={120}
                onChange={(event) => setInput(event.target.value)}
              />
            </div>
            <Button type="submit" variant="outline">
              <Search aria-hidden />
              Cari
            </Button>
            <Button
              type="button"
              onClick={() => setDraft({ key: 'create', product: emptyProduct })}
            >
              <Plus aria-hidden />
              Tambah produk
            </Button>
            <ProductExcelImport
              kind="master"
              onComplete={() => refreshMasterData(queryClient)}
            />
            <ProductExcelImport
              kind="bom"
              onComplete={() => refreshMasterData(queryClient)}
            />
          </form>
          {selected.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
              <span className="mr-auto text-sm font-medium">
                {selected.length} dari 50 SKU terpilih
              </span>
              <Button variant="outline" onClick={() => setSelected([])}>
                Batal pilih semua
              </Button>
              <Button onClick={() => setCategory('warehouse')}>
                Diproses gudang
              </Button>
              <Button onClick={() => setCategory('seller')}>
                Barang seller
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  remove.reset();
                  setTarget(selected);
                }}
              >
                Hapus pilihan
              </Button>
            </div>
          )}
          <Sheet
            open={Boolean(category)}
            onOpenChange={(open) => {
              if (!open && !batch.isPending) setCategory(undefined);
            }}
          >
            <SheetContent
              side="bottom"
              className="mx-auto max-h-[85dvh] max-w-lg rounded-t-xl p-6"
              aria-describedby="batch-info"
            >
              <SheetTitle>Ubah kategori {selected.length} SKU?</SheetTitle>
              <p id="batch-info">
                {category === 'warehouse'
                  ? 'Diproses gudang. Pesanan dengan SKU ini akan tampil di Daftar Pesanan dan Dasbor.'
                  : 'Barang seller. SKU ini akan keluar dari Daftar Pesanan dan Dasbor. Paket dan SKU dengan stok atau produksi gudang tidak bisa dialihkan.'}
              </p>
              <ul className="min-h-0 overflow-y-auto text-sm wrap-anywhere">
                {selected.map((sku) => (
                  <li key={sku} className="py-1">
                    {sku}
                  </li>
                ))}
              </ul>
              {batch.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {batch.error.message}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-3">
                <Button
                  variant="outline"
                  disabled={batch.isPending}
                  onClick={() => setCategory(undefined)}
                >
                  Batal
                </Button>
                <Button
                  disabled={batch.isPending || !category}
                  onClick={() => category && batch.mutate(category)}
                >
                  {batch.isPending ? 'Menyimpan...' : 'Terapkan kategori'}
                </Button>
              </div>
            </SheetContent>
          </Sheet>
          {current.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              Memuat produk…
            </p>
          )}
          {current.isError && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border bg-card p-5"
            >
              <p className="text-sm text-danger-foreground">
                Produk gagal dimuat.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void current.refetch()}
              >
                Coba lagi
              </Button>
            </div>
          )}
          {current.isSuccess && count === 0 && (
            <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
              {search.text
                ? 'Tidak ada produk yang cocok.'
                : 'Belum ada produk.'}
            </p>
          )}
          {count > 0 && (
            <ul className="divide-y rounded-2xl border bg-card">
              {master.data?.rows.slice(0, pageSize).map((item) => (
                <li
                  key={item.sku}
                  className="flex flex-wrap items-center gap-3 p-4"
                >
                  <label className="grid size-11 cursor-pointer place-items-center">
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      aria-label={'Pilih SKU ' + item.sku}
                      checked={selected.includes(item.sku)}
                      disabled={
                        selected.length >= 50 && !selected.includes(item.sku)
                      }
                      onChange={(event) => {
                        setSelected(
                          event.target.checked
                            ? [...selected, item.sku]
                            : selected.filter((sku) => sku !== item.sku),
                        );
                        batch.reset();
                      }}
                    />
                  </label>
                  <ProductPhoto key={item.image_url} url={item.image_url} />
                  <div className="min-w-36 flex-1 space-y-1 wrap-anywhere">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.components.length > 0 && <BundleBadge />}
                      <p className="font-semibold">{item.display_name}</p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      SKU {item.sku}
                    </p>
                    {item.components.length > 0 && (
                      <p className="text-sm">
                        <span className="text-muted-foreground">
                          Isi paket:
                        </span>{' '}
                        {item.components
                          .map(
                            (component) =>
                              `${component.component_sku} ×${component.quantity}`,
                          )
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                  <span className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">
                    {item.process_in_warehouse
                      ? 'Diproses gudang'
                      : item.supplied_by_seller
                        ? 'Barang seller'
                        : 'Nonaktif'}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => edit(item)}
                  >
                    Ubah
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      remove.reset();
                      setTarget([item.sku]);
                    }}
                    aria-label={'Hapus ' + item.display_name + ' ' + item.sku}
                  >
                    Hapus
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Sheet
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setTarget(undefined);
        }}
      >
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[85dvh] max-w-lg rounded-t-xl p-6"
          aria-describedby="delete-master-info"
        >
          <SheetTitle>Hapus {target?.length} produk master?</SheetTitle>
          <p id="delete-master-info">
            SKU ini akan hilang dari Produk Master dan Daftar Pesanan. Produk di
            marketplace tetap tersedia. Jika satu SKU masih digunakan, seluruh
            penghapusan dibatalkan.
          </p>
          <ul className="min-h-0 overflow-y-auto text-sm wrap-anywhere">
            {target?.map((sku) => (
              <li key={sku} className="py-1">
                {sku}
              </li>
            ))}
          </ul>
          {remove.isError && (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setTarget(undefined)}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending || !target}
              onClick={() => target && remove.mutate(target)}
            >
              {remove.isPending ? 'Menghapus...' : 'Hapus produk'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      {tab === 'master' && master.isSuccess && (
        <ListPagination
          page={page}
          pageSize={pageSize}
          total={master.data.total}
          unit="produk"
          onPage={setPage}
          hasNext={count > pageSize}
        />
      )}
    </div>
  );
}
