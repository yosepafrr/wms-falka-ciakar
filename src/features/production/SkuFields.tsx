import { useId, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { getSupabaseClient } from '@/lib/supabase/client';
import { LoadError } from './PicHome';

/** Cari lalu pilih SKU gudang yang bisa dipotong. `children` mengisi baris yang sama. */
export function SkuFields({
  sku,
  onChange,
  children,
}: {
  sku: string;
  onChange: (sku: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const options = useQuery({
    queryKey: ['cut-options', search.trim()],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_cut_options', { p_search: search.trim() })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the SKU list.');
      return data.map((row) => ({ value: row.sku, label: row.sku }));
    },
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <Label htmlFor={`${id}-search`} className="text-xs">
            Cari SKU
          </Label>
          <Input
            id={`${id}-search`}
            autoFocus
            autoComplete="off"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              onChange('');
            }}
          />
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <Label htmlFor={`${id}-sku`} className="text-xs">
            SKU
          </Label>
          <Select
            id={`${id}-sku`}
            className="w-full"
            value={sku}
            placeholder={
              options.data?.length === 0 ? 'SKU tidak ditemukan' : 'Pilih SKU'
            }
            disabled={!options.data?.length}
            options={options.data ?? []}
            onValueChange={onChange}
          />
        </div>
        {children}
      </div>
      {options.data?.length === 20 && (
        <p className="text-xs text-muted-foreground">
          Menampilkan 20 SKU pertama. Ketik di Cari SKU untuk mempersempit.
        </p>
      )}
      {options.isError && (
        <LoadError onRetry={options.refetch}>
          Daftar SKU gagal dimuat.
        </LoadError>
      )}
    </>
  );
}
