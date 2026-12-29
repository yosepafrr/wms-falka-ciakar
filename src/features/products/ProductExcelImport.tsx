import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { getSupabaseClient } from '@/lib/supabase/client';

const checks = z.array(
  z.object({ sku: z.string(), issue: z.string().nullable() }),
);

const formats = {
  bom: {
    sheet: 'BOM',
    headers: ['SKU paket', 'Komponen 1', 'Komponen 2', 'Komponen 3'],
    button: 'Impor BOM',
    title: 'Impor BOM paket',
    description:
      'Gunakan lembar BOM dengan kolom SKU paket, Komponen 1, Komponen 2, dan Komponen 3. Setiap komponen berjumlah 1. BOM yang sudah ada dilewati.',
    unit: 'BOM',
    rpc: 'import_product_bom',
  },
  master: {
    sheet: 'Master',
    headers: ['SKU', 'Nama produk', 'Kategori'],
    button: 'Impor Master',
    title: 'Impor produk master',
    description:
      'Gunakan lembar Master dengan kolom SKU, Nama produk, dan Kategori. Pilih Diproses gudang, Barang seller, atau Nonaktif. SKU yang sudah terdaftar dilewati.',
    unit: 'produk master',
    rpc: 'import_master_products',
  },
} as const;

type Format = (typeof formats)[keyof typeof formats];

async function readRows(file: File, format: Format) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 2_000_000)
    throw new Error('Pilih file Excel .xlsx maksimal 2 MB.');
  const { readSheet } = await import('read-excel-file/browser');
  const [header, ...rows] = await readSheet(file, format.sheet).catch(() => {
    throw new Error(
      'File tidak dapat dibaca. Pastikan ada lembar ' + format.sheet + '.',
    );
  });
  if (
    header?.length !== format.headers.length ||
    format.headers.some((name, i) => header[i] !== name)
  )
    throw new Error('Periksa judul kolom di lembar ' + format.sheet + '.');
  if (!rows.length || rows.length > 1000)
    throw new Error(
      'Isi lembar ' + format.sheet + ' dengan 1 sampai 1.000 baris.',
    );
  return rows.map((row, index) => {
    const [sku, first, second, third] = row.map((cell) =>
      typeof cell === 'string' ? cell.trim() : '',
    );
    if (
      !sku ||
      !first ||
      !second ||
      row.length > format.headers.length ||
      row.some((cell) => cell !== null && typeof cell !== 'string')
    )
      throw new Error('Periksa data pada baris ' + (index + 2) + '.');
    return format.sheet === 'BOM'
      ? { sku, parts: [first, second, third].filter(Boolean) }
      : { sku, name: first, category: second };
  });
}

type ImportRow = Awaited<ReturnType<typeof readRows>>[number];

async function checkRows(format: Format, rows: ImportRow[], apply: boolean) {
  const { data, error } = await getSupabaseClient().rpc(format.rpc, {
    p_rows: rows,
    p_apply: apply,
  });
  if (error)
    throw new Error(
      apply
        ? 'Impor gagal. Muat ulang file untuk memeriksa perubahan pada produk master.'
        : 'Pratinjau gagal dimuat. Periksa akses dan coba lagi.',
    );
  const result = checks.parse(data);
  if (
    result.length !== rows.length ||
    result.some((item, i) => item.sku !== rows[i].sku)
  )
    throw new Error('Hasil pemeriksaan tidak sesuai dengan file.');
  return result;
}

export function ProductExcelImport({
  kind,
  onComplete,
}: {
  kind: keyof typeof formats;
  onComplete: () => Promise<void>;
}) {
  const format = formats[kind];
  const fileId = kind + '-file';
  const [open, setOpen] = useState(false);
  const preview = useMutation({
    async mutationFn(file: File) {
      const rows = await readRows(file, format);
      const results = await checkRows(format, rows, false);
      return rows.map((row, index) => ({
        row,
        issue: results[index].issue,
      }));
    },
  });
  const ready = preview.data?.filter((row) => !row.issue) ?? [];
  const save = useMutation({
    mutationFn: () =>
      checkRows(
        format,
        ready.map(({ row }) => row),
        true,
      ),
    async onSuccess(result) {
      setOpen(false);
      toast.success(result.length + ' ' + format.unit + ' berhasil disimpan.');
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
        {format.button}
      </Button>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-2xl rounded-t-xl p-5"
        aria-describedby={fileId + '-info'}
      >
        <SheetTitle>{format.title}</SheetTitle>
        <p id={fileId + '-info'} className="text-sm">
          {format.description}
        </p>
        <div className="space-y-2">
          <Label htmlFor={fileId}>File Excel (.xlsx)</Label>
          <Input
            id={fileId}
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
        {preview.isPending && <p role="status">Memeriksa data...</p>}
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
              {preview.data.map(({ row, issue }, i) => (
                <li key={i} className="p-3">
                  <strong>{row.sku}</strong>
                  <p>
                    {row.parts
                      ? row.parts.join(' + ')
                      : row.name + ' - ' + row.category}
                  </p>
                  {issue && (
                    <p className="text-warning-foreground bg-warning px-2 py-1">
                      {issue}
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
              : 'Simpan ' + ready.length + ' ' + format.unit}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
