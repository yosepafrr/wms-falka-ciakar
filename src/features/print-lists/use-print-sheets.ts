import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { documentUrl } from '@/features/orders/labels';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Json } from '@/lib/supabase/database.types';
import { createListPdf, type PdfContent } from './print-pdf';

export type SheetKind = 'picking' | 'cutting' | 'sewing';

const fileNames: Record<SheetKind, string> = {
  picking: 'daftar-ambil',
  cutting: 'daftar-potong',
  sewing: 'daftar-jahit',
};

function printError(message: string | undefined) {
  if (message?.includes('Nothing left'))
    return 'Semua isi daftar ini baru saja dicetak atau berubah. Daftar sudah dimuat ulang.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses untuk mencetak daftar ini.';
  if (message?.includes('Active print sheet'))
    return 'Cetakan ini sudah dibatalkan.';
  return 'Cetakan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

/**
 * Di komputer PDF dibuka di tab baru seperti label pengiriman. Di HP, tablet,
 * dan aplikasi terpasang, PDF disimpan sebagai berkas agar pengguna tidak
 * keluar dari WMS.
 */
export function opensInNewTab() {
  return !window.matchMedia('(pointer: coarse), (display-mode: standalone)')
    .matches;
}

/** Tab dibuka langsung saat diklik agar tidak diblokir browser. */
function openWaitingTab() {
  const tab = opensInNewTab() ? window.open('', '_blank') : null;
  if (tab) {
    tab.document.title = 'Menyiapkan PDF…';
    tab.document.body.textContent = 'Menyiapkan PDF…';
  }
  return tab;
}

async function fetchSheet(kind: SheetKind, id: number, signal?: AbortSignal) {
  const request = getSupabaseClient().rpc('get_print_sheet', {
    p_sheet_id: id,
  });
  const { data, error } = await (
    signal ? request.abortSignal(signal) : request
  ).single();
  if (error || data.kind !== kind)
    throw new Error('Could not read the print sheet.');
  return data;
}

/**
 * Cetakan disimpan lebih dulu, lalu isi yang tersimpan itulah yang dibuat PDF.
 * Dengan begitu kertas selalu sama dengan yang ditandai sudah dicetak.
 */
export function usePrintSheets(
  kind: SheetKind,
  buildContent: (rows: Json) => PdfContent,
) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const param = Number(params.get('sheet'));
  const sheetId = Number.isSafeInteger(param) && param > 0 ? param : null;

  const sheet = useQuery({
    queryKey: ['print-sheets', 'sheet', kind, sheetId],
    enabled: sheetId !== null,
    queryFn: ({ signal }) => fetchSheet(kind, sheetId ?? 0, signal),
  });
  const history = useQuery({
    queryKey: ['print-sheets', 'history', kind],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_print_sheets', { p_kind: kind })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the print history.');
      return data;
    },
  });

  const refresh = () =>
    Promise.all(
      ['print-sheets', 'packing-queue', 'production-board', 'sewing-queue'].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const pdf = useMutation({
    async mutationFn({ id, tab }: { id: number; tab: Window | null }) {
      const saved = await fetchSheet(kind, id);
      const file = await createListPdf(saved, buildContent(saved.rows));
      const url = documentUrl(file);
      if (tab) {
        tab.location.href = url;
        return;
      }
      const link = document.createElement('a');
      link.href = url;
      link.download = `${fileNames[kind]}-${id}.pdf`;
      link.click();
    },
    onError(_, { tab }) {
      tab?.close();
      toast.error('PDF gagal dibuat. Periksa koneksi Anda, lalu coba lagi.');
    },
  });
  const create = useMutation({
    async mutationFn({ orderIds }: { orderIds: string[]; tab: Window | null }) {
      const client = getSupabaseClient();
      const { data, error } =
        kind === 'picking'
          ? await client.rpc('create_picking_sheet', { p_order_ids: orderIds })
          : await client.rpc(
              kind === 'cutting'
                ? 'create_cutting_sheet'
                : 'create_sewing_sheet',
            );
      if (error) throw new Error(printError(error.message));
      return data;
    },
    onSuccess(id, { tab }) {
      setParams({ sheet: String(id) });
      void refresh();
      if (tab) pdf.mutate({ id, tab });
      else if (opensInNewTab())
        toast.info('Tab baru diblokir browser. Tekan Buka PDF.');
    },
    onError(error, { tab }) {
      tab?.close();
      toast.error(error.message);
      void refresh();
    },
  });
  const cancel = useMutation({
    async mutationFn(id: number) {
      const { error } = await getSupabaseClient().rpc('cancel_print_sheet', {
        p_sheet_id: id,
      });
      if (error) throw new Error(printError(error.message));
    },
    async onSuccess(_, id) {
      toast.success(
        `Cetakan no. ${id} dibatalkan. Isinya kembali ke daftar yang belum dicetak.`,
      );
      setParams({});
      await refresh();
    },
    onError(error) {
      toast.error(error.message);
      void refresh();
    },
  });

  return {
    sheetId,
    sheet,
    history,
    create,
    pdf,
    cancel,
    print: (orderIds: string[] = []) =>
      create.mutate({ orderIds, tab: openWaitingTab() }),
    openPdf: (id: number) => pdf.mutate({ id, tab: openWaitingTab() }),
  };
}
