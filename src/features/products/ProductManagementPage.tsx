import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon, Plus, Search } from 'lucide-react';
import { Navigate, useOutletContext } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Profile } from '@/features/auth/RequireProfile';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Tables } from '@/lib/supabase/database.types';

type Tab = 'marketplace' | 'master';
type SearchField = 'display_name' | 'sku';
type MasterProduct = Tables<'master_products'>;
const pageSize = 20;
const imageSchema = z.url({ protocol: /^https$/, hostname: z.regexes.domain });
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
});

type ProductForm = z.infer<typeof productSchema>;
type Draft = { key: string; product: ProductForm; existingSku?: string };
const emptyProduct: ProductForm = {
  sku: '',
  display_name: '',
  image_url: '',
  process_in_warehouse: false,
};

function ProductPhoto({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {url && !failed && imageSchema.safeParse(url).success ? (
        <img
          alt=""
          src={url}
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <ImageIcon aria-hidden className="size-5" />
      )}
    </div>
  );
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
  const [validation, setValidation] = useState<string>();
  const firstField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    firstField.current?.focus();
  }, []);
  const save = useMutation({
    async mutationFn(value: ProductForm) {
      const db = getSupabaseClient();
      const fields = {
        display_name: value.display_name,
        image_url: value.image_url || null,
        process_in_warehouse: value.process_in_warehouse,
      };
      const write = draft.existingSku
        ? db.from('master_products').update(fields).eq('sku', draft.existingSku)
        : db.from('master_products').insert({ ...fields, sku: value.sku });
      const { error } = await write.select('sku').single();
      if (error?.code === '23505')
        throw new Error(
          'SKU sudah ada di Produk Master. Buka produk tersebut untuk mengubahnya.',
        );
      if (error)
        throw new Error(
          'Produk gagal disimpan. Periksa koneksi dan akses Anda, lalu coba lagi.',
        );
    },
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['master-products'] }),
        queryClient.invalidateQueries({ queryKey: ['marketplace-orders'] }),
      ]);
      toast.success('Produk master disimpan.');
      onClose();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = productSchema.safeParse(product);
    setValidation(result.error?.issues[0]?.message);
    if (result.success) save.mutate(result.data);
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
          <Input
            id="product-sku"
            ref={draft.existingSku ? undefined : firstField}
            value={product.sku}
            readOnly={Boolean(draft.existingSku)}
            onChange={(event) =>
              setProduct({ ...product, sku: event.target.value })
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-name">Nama produk</Label>
          <Input
            id="product-name"
            ref={draft.existingSku ? firstField : undefined}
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
            })
          }
        />
        Diproses gudang
      </label>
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

function Products() {
  const [tab, setTab] = useState<Tab>('marketplace');
  const [page, setPage] = useState(0);
  const [input, setInput] = useState('');
  const [field, setField] = useState<SearchField>('sku');
  const [search, setSearch] = useState({
    field: 'sku' as SearchField,
    text: '',
  });
  const [draft, setDraft] = useState<Draft>();
  const first = page * pageSize;
  const pattern = `%${search.text.replace(/[\\%_]/g, '\\$&')}%`;
  const marketplace = useQuery({
    queryKey: ['marketplace-products', search, page],
    enabled: tab === 'marketplace',
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_products')
        .select(
          'sku, store_id, display_name, variant_name, image_url, marketplace_stores(display_name, platform)',
        )
        .ilike(search.field, pattern)
        .order('sku')
        .order('store_id')
        .range(first, first + pageSize)
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });
  const master = useQuery({
    queryKey: ['master-products', search, page],
    enabled: tab === 'master',
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('master_products')
        .select('*')
        .ilike(search.field, pattern)
        .order('sku')
        .range(first, first + pageSize)
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });
  const current = tab === 'marketplace' ? marketplace : master;
  const count = current.data?.length ?? 0;

  function edit(product: MasterProduct) {
    setDraft({
      key: `edit:${product.sku}`,
      existingSku: product.sku,
      product: { ...product, image_url: product.image_url ?? '' },
    });
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        Kelola Produk
      </h1>
      <nav aria-label="Jenis produk" className="flex flex-wrap gap-2">
        {(['marketplace', 'master'] as const).map((value) => (
          <Button
            key={value}
            type="button"
            variant={tab === value ? 'default' : 'outline'}
            aria-pressed={tab === value}
            onClick={() => {
              setTab(value);
              setPage(0);
              setDraft(undefined);
            }}
          >
            {value === 'marketplace' ? 'Produk Marketplace' : 'Produk Master'}
          </Button>
        ))}
      </nav>
      <p className="text-sm text-muted-foreground">
        {tab === 'marketplace'
          ? 'Produk dari pesanan Shopee dan TikTok Shop yang sudah tersinkron.'
          : 'Aktifkan SKU yang boleh masuk daftar kerja gudang.'}
      </p>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch({ field, text: input.trim() });
          setPage(0);
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="space-y-2">
          <Label htmlFor="product-search-field">Cari berdasarkan</Label>
          <select
            id="product-search-field"
            value={field}
            onChange={(event) =>
              setField(event.target.value === 'sku' ? 'sku' : 'display_name')
            }
            className="h-11 rounded-md border border-input bg-card px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="sku">SKU</option>
            <option value="display_name">Nama produk</option>
          </select>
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
        {tab === 'master' && (
          <Button
            type="button"
            onClick={() => setDraft({ key: 'create', product: emptyProduct })}
          >
            <Plus aria-hidden />
            Tambah produk
          </Button>
        )}
      </form>
      {draft && (
        <MasterEditor
          key={draft.key}
          draft={draft}
          onClose={() => setDraft(undefined)}
        />
      )}
      {current.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat produk…
        </p>
      )}
      {current.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">Produk gagal dimuat.</p>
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
          {search.text ? 'Tidak ada produk yang cocok.' : 'Belum ada produk.'}
        </p>
      )}
      {count > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {tab === 'marketplace' &&
            marketplace.data?.slice(0, pageSize).map((item) => (
              <li
                key={item.store_id + ':' + item.sku}
                className="flex flex-wrap items-center gap-3 p-4"
              >
                <ProductPhoto key={item.image_url} url={item.image_url} />
                <div className="min-w-36 flex-1 space-y-1 wrap-anywhere">
                  <p className="font-semibold">{item.display_name}</p>
                  <p className="text-sm text-muted-foreground">
                    {[
                      item.variant_name,
                      item.sku,
                      item.marketplace_stores.display_name,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      key: `listing:${item.store_id}:${item.sku}`,
                      product: {
                        ...emptyProduct,
                        sku: item.sku,
                        display_name: [item.display_name, item.variant_name]
                          .filter(Boolean)
                          .join(' · ')
                          .slice(0, 500),
                        image_url: item.image_url ?? '',
                      },
                    })
                  }
                >
                  Tambah ke master
                </Button>
              </li>
            ))}
          {tab === 'master' &&
            master.data?.slice(0, pageSize).map((item) => (
              <li
                key={item.sku}
                className="flex flex-wrap items-center gap-3 p-4"
              >
                <ProductPhoto key={item.image_url} url={item.image_url} />
                <div className="min-w-36 flex-1 space-y-1 wrap-anywhere">
                  <p className="font-semibold">{item.display_name}</p>
                  <p className="text-sm text-muted-foreground">
                    SKU {item.sku}
                  </p>
                </div>
                <span className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">
                  {item.process_in_warehouse ? 'Diproses gudang' : 'Nonaktif'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => edit(item)}
                >
                  Ubah
                </Button>
              </li>
            ))}
        </ul>
      )}
      {(page > 0 || count > pageSize) && (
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
            disabled={count <= pageSize}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya
          </Button>
        </div>
      )}
    </div>
  );
}

export function ProductManagementPage() {
  return useOutletContext<Profile>().role === 'owner' ? (
    <Products />
  ) : (
    <Navigate replace to="/access-denied" />
  );
}
