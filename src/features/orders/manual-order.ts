import { useMutation, useQueryClient } from '@tanstack/react-query';
import { orderKeys } from '@/features/notifications/useOrderRealtime';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { ManualDeliveryChoice } from './ManualDelivery';

function manualOrderError(message: string) {
  if (message.includes('already packed'))
    return 'Pesanan sudah dipacking, jadi tidak bisa diubah atau dibatalkan. Gudang harus membatalkan packing-nya dulu.';
  if (message.includes('not packed'))
    return 'Pesanan belum dipacking, jadi belum bisa ditandai sudah diserahkan.';
  if (message.includes('already closed'))
    return 'Pesanan ini sudah selesai atau sudah dibatalkan.';
  if (message.includes('product was not found'))
    return 'Salah satu produk tidak lagi diproses gudang. Hapus produk itu, lalu pilih lagi.';
  if (message.includes('Ship date'))
    return 'Batas kirim tidak boleh sebelum hari ini atau lebih dari satu tahun.';
  if (message.includes('not ready'))
    return 'Barang pesanan ini belum siap, jadi cara penyerahannya belum bisa dipilih.';
  if (message.includes('not complete'))
    return 'Lengkapi nama, nomor telepon, alamat penerima, dan metode pembayaran.';
  if (message.includes('access'))
    return 'Akun Anda tidak memiliki akses untuk mengelola pesanan manual.';
  return 'Pesanan manual gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function useInvalidateOrders() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [...orderKeys, 'seller-orders', 'seller-summary'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export type NewManualOrder = {
  /** Dipakai sebagai ID pesanan agar kiriman ulang tidak membuat pesanan ganda. */
  requestId: string;
  items: { sku: string; quantity: number }[];
  shipDate?: string;
  note?: string;
};

export function useCreateManualOrder(onCreated: (id: string) => void) {
  const invalidate = useInvalidateOrders();
  return useMutation({
    async mutationFn(value: NewManualOrder) {
      const { data, error } = await getSupabaseClient()
        .rpc('create_manual_order', {
          p_request_id: value.requestId,
          p_items: value.items,
          ...(value.shipDate ? { p_ship_date: value.shipDate } : {}),
          ...(value.note ? { p_note: value.note } : {}),
        })
        .single();
      if (error) throw new Error(manualOrderError(error.message));
      return data;
    },
    async onSuccess(order) {
      await invalidate();
      onCreated(order.id);
    },
  });
}

export function useSetManualDelivery(orderId: string, onSaved: () => void) {
  const invalidate = useInvalidateOrders();
  return useMutation({
    async mutationFn(value: ManualDeliveryChoice) {
      const { error } = await getSupabaseClient().rpc('set_manual_delivery', {
        p_order_id: orderId,
        p_method: value.method,
        ...(value.method === 'ship' && {
          p_recipient_name: value.recipientName,
          p_recipient_phone: value.recipientPhone,
          p_recipient_address: value.recipientAddress,
          p_payment_method: value.paymentMethod,
        }),
      });
      if (error) throw new Error(manualOrderError(error.message));
    },
    async onSuccess() {
      await invalidate();
      onSaved();
    },
  });
}

/** Dengan alasan pesanan dibatalkan, tanpa alasan pesanan ditandai sudah diserahkan. */
export function useCloseManualOrder(orderId: string, onClosed: () => void) {
  const invalidate = useInvalidateOrders();
  return useMutation({
    async mutationFn(reason?: string) {
      const client = getSupabaseClient();
      const { error } = reason
        ? await client.rpc('cancel_manual_order', {
            p_order_id: orderId,
            p_reason: reason,
          })
        : await client.rpc('complete_manual_order', { p_order_id: orderId });
      if (error) throw new Error(manualOrderError(error.message));
    },
    async onSuccess() {
      await invalidate();
      onClosed();
    },
  });
}
