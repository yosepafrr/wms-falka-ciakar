import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { getSupabaseClient } from '@/lib/supabase/client';

const headers = ['SKU paket', 'Komponen 1', 'Komponen 2', 'Komponen 3'];
const checks = z.array(
  z.object({ sku: z.string(), issue: z.string().nullable() }),
);
type Bundle = { sku: string; parts: string[] };

async function readBundles(file: File) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 2_000_000)
    throw new Error('Pilih file Excel .xlsx maksimal 2 MB.');
  const { readSheet } = await import('read-excel-file/browser');
  const [header, ...rows] = await readSheet(file, 'BOM').catch(() => {
    throw new Error('File tidak dapat dibaca. Pastikan ada lembar BOM.');
  });
  if (
    header?.length !== headers.length ||
    headers.some((name, i) => header[i] !== name)
  )
    throw new Error('Periksa judul kolom di lembar BOM.');
  if (!rows.length || rows.length > 1000)
    throw new Error('Isi lembar BOM dengan 1 sampai 1.000 paket.');
  return rows.map((row, index) => {
    const [sku, ...parts] = row.map((cell) =>
      typeof cell === 'string' ? cell.trim() : '',
    );
    if (
      !sku ||
      !parts[0] ||
      !parts[1] ||
      row.length > 4 ||
      row.some((cell) => cell !== null && typeof cell !== 'string')
    )
      throw new Error(
        'Periksa SKU dan komponen pada baris ' + (index + 2) + '.',
      );
    return { sku, parts: parts.filter(Boolean) };
  });
}

async function checkBundles(rows: Bundle[], apply: boolean) {
  const { data, error } = await getSupabaseClient().rpc('import_product_bom', {
    p_rows: rows,
    p_apply: apply,
  });
  if (error)
    throw new Error(
      apply
        ? 'Impor gagal. Muat ulang file untuk memeriksa perubahan pada produk master.'
        : 'Pratinjau gagal dimuat. Periksa akses dan coba lagi.',
    );
  return checks.parse(data);
}

export function BomImport({ onComplete }: { onComplete: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const preview = useMutation({
    async mutationFn(file: File) {
      const rows = await readBundles(file);
      const results = await checkBundles(rows, false);
      return rows.map((row, index) => ({
        ...row,
        issue: results[index].issue,
      }));
    },
  });
  const ready = preview.data?.filter((row) => !row.issue) ?? [];
  const save = useMutation({
    mutationFn: () =>
      checkBundles(
        ready.map(({ sku, parts }) => ({ sku, parts })),
        true,
      ),
    async onSuccess(result) {
      setOpen(false);
      toast.success(result.length + ' BOM paket berhasil disimpan.');
      await onComplete();
    },
  });
  const busy = preview.isPending || save.isPending;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        preview.reset();
        save.reset();
        setOpen(next);
      }}
    >
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Impor BOM
      </Button>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-2xl rounded-t-xl p-5"
        aria-describedby="bom-info"
      >
        <SheetTitle>Impor BOM paket</SheetTitle>
        <p id="bom-info" className="text-sm">
          Gunakan lembar BOM dengan kolom SKU paket, Komponen 1, Komponen 2, dan
          Komponen 3. Setiap komponen berjumlah 1. BOM yang sudah ada dilewati.
        </p>
        <div className="space-y-2">
          <Label htmlFor="bom-file">File Excel (.xlsx)</Label>
          <Input
            id="bom-file"
            onClick={(event) => {
              event.currentTarget.value = '';
            }}
            type="file"
            accept=".xlsx"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              save.reset();
              preview.mutate(file);
            }}
          />
        </div>
        {preview.variables && (
          <p className="text-sm wrap-anywhere">{preview.variables.name}</p>
        )}
        {preview.isPending && <p role="status">Memeriksa paket...</p>}
        {(preview.error || save.error) && (
          <p role="alert" className="text-sm text-destructive">
            {preview.error?.message ?? save.error?.message}
          </p>
        )}
        {preview.data && (
          <>
            <p className="font-medium">
              {ready.length} siap diimpor, {preview.data.length - ready.length}{' '}
              dilewati
            </p>
            <ul className="min-h-0 overflow-y-auto divide-y rounded-lg border text-sm wrap-anywhere">
              {preview.data.map((row, i) => (
                <li key={i} className="p-3">
                  <strong>{row.sku}</strong>
                  <p>{row.parts.join(' + ')}</p>
                  {row.issue && (
                    <p className="text-warning-foreground bg-warning px-2 py-1">
                      {row.issue}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Batal
          </Button>
          <Button
            disabled={busy || !ready.length || save.isError}
            onClick={() => save.mutate()}
          >
            {save.isPending
              ? 'Menyimpan...'
              : 'Simpan ' + ready.length + ' BOM'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
