import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { getSupabaseClient } from '@/lib/supabase/client';

export type SheetKind = 'picking' | 'cutting';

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
 * Cetakan disimpan lebih dulu, lalu isi yang tersimpan itulah yang dicetak.
 * Dengan begitu kertas selalu sama dengan yang ditandai sudah dicetak.
 */
export function usePrintSheets(kind: SheetKind) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const param = Number(params.get('sheet'));
  const sheetId = Number.isSafeInteger(param) && param > 0 ? param : null;
  const waitingToPrint = useRef<number>(undefined);

  const sheet = useQuery({
    queryKey: ['print-sheets', 'sheet', kind, sheetId],
    enabled: sheetId !== null,
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_print_sheet', { p_sheet_id: sheetId ?? 0 })
        .abortSignal(signal)
        .single();
      if (error || data.kind !== kind)
        throw new Error('Could not read the print sheet.');
      return data;
    },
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

  const loadedId = sheet.data?.id;
  useEffect(() => {
    if (loadedId === undefined || waitingToPrint.current !== loadedId) return;
    waitingToPrint.current = undefined;
    window.print();
  }, [loadedId]);

  const refresh = () =>
    Promise.all(
      ['print-sheets', 'packing-queue', 'production-board'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const create = useMutation({
    async mutationFn(orderIds: string[]) {
      const client = getSupabaseClient();
      const { data, error } =
        kind === 'picking'
          ? await client.rpc('create_picking_sheet', { p_order_ids: orderIds })
          : await client.rpc('create_cutting_sheet');
      if (error) throw new Error(printError(error.message));
      return data;
    },
    onSuccess(id) {
      waitingToPrint.current = id;
      setParams({ sheet: String(id) });
      void refresh();
    },
    onError(error) {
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

  return { sheetId, sheet, history, create, cancel };
}
