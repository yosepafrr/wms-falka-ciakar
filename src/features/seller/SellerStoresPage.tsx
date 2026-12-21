import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';

const noSeller = 'none';

export function SellerStoresPage() {
  const queryClient = useQueryClient();
  const stores = useQuery({
    queryKey: ['store-sellers'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('list_store_sellers')
        .abortSignal(signal);
      if (error) throw new Error('Could not read store sellers.');
      return data;
    },
  });
  const sellers = useQuery({
    queryKey: ['seller-accounts'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('list_seller_accounts')
        .abortSignal(signal);
      if (error) throw new Error('Could not read seller accounts.');
      return data;
    },
  });
  const assign = useMutation({
    async mutationFn(value: { storeId: string; sellerId: string }) {
      const { error } = await getSupabaseClient().rpc('set_store_seller', {
        p_store_id: value.storeId,
        ...(value.sellerId === noSeller ? {} : { p_seller_id: value.sellerId }),
      });
      if (error)
        throw new Error(
          'Pemilik toko gagal disimpan. Pastikan akun masih berstatus Seller, lalu coba lagi.',
        );
    },
    async onSuccess() {
      await queryClient.invalidateQueries({ queryKey: ['store-sellers'] });
      toast.success('Pemilik toko disimpan.');
    },
    onError(error) {
      toast.error(error.message);
    },
  });
  const options = [
    { value: noSeller, label: 'Belum ada seller' },
    ...(sellers.data ?? []).map((seller) => ({
      value: seller.id,
      label: seller.display_name ?? seller.email ?? seller.id,
    })),
  ];
  const failed = stores.isError || sellers.isError;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Kelola Seller
        </h1>
        <p className="text-sm text-muted-foreground">
          Tautkan setiap toko marketplace ke akun seller pemiliknya. Seller
          hanya melihat pesanan dari toko yang ditautkan. Ubah role akun menjadi
          Seller di Kelola Pengguna terlebih dahulu.
        </p>
      </div>
      {(stores.isPending || sellers.isPending) && !failed && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat toko…
        </p>
      )}
      {failed && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Data toko gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void stores.refetch();
              void sellers.refetch();
            }}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {stores.isSuccess && sellers.isSuccess && (
        <>
          {sellers.data.length === 0 && (
            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
              Belum ada akun dengan role Seller.
            </p>
          )}
          {stores.data.length === 0 ? (
            <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
              Belum ada toko marketplace yang terhubung.
            </p>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card">
              {stores.data.map((store) => (
                <li
                  key={store.store_id}
                  className="flex flex-wrap items-center gap-3 p-4"
                >
                  <div className="min-w-40 flex-1 wrap-anywhere">
                    <p className="font-semibold">{store.display_name}</p>
                    <p className="text-sm text-muted-foreground">
                      {store.platform === 'shopee' ? 'Shopee' : 'TikTok Shop'} ·
                      ID toko {store.external_shop_id}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label
                      htmlFor={`seller-${store.store_id}`}
                      className="sr-only"
                    >
                      Seller pemilik {store.display_name}
                    </Label>
                    <Select<string>
                      id={`seller-${store.store_id}`}
                      className="w-60"
                      disabled={assign.isPending}
                      value={store.seller_id ?? noSeller}
                      options={options}
                      onValueChange={(sellerId) =>
                        assign.mutate({ storeId: store.store_id, sellerId })
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
