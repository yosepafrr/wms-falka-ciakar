import { FunctionsHttpError } from '@supabase/supabase-js';
import type { QueryClient } from '@tanstack/react-query';
import { getSupabaseClient } from '@/lib/supabase/client';

const failures: Record<string, string> = {
  not_arranged:
    'Pengiriman pesanan ini belum diatur. Atur pengiriman dulu, lalu cetak labelnya.',
  package_not_found:
    'Paket tidak lagi ditemukan pada pesanan ini. Sinkronkan pesanan, lalu coba lagi.',
  token_refreshing:
    'Akses toko sedang diperbarui. Coba cetak lagi sekitar satu menit lagi.',
  label_not_ready:
    'Label masih disiapkan marketplace. Coba lagi beberapa saat lagi.',
  provider_unavailable: 'Marketplace sedang tidak merespons. Coba lagi nanti.',
  provider_rejected:
    'Marketplace menolak permintaan label. Pastikan resi sudah ada dan aplikasi punya izin label, atau cetak dari Seller Center.',
  forbidden: 'Akun Anda tidak memiliki akses untuk mencetak label.',
  unauthenticated: 'Sesi Anda berakhir. Masuk kembali, lalu coba lagi.',
};

export async function fetchLabel(orderId: string, packageId: string) {
  const { data, error } = await getSupabaseClient().functions.invoke<Blob>(
    'shipping-label',
    { body: { orderId, packageId } },
  );
  if (error) {
    let code = '';
    if (error instanceof FunctionsHttpError) {
      const response = error.context as Response;
      const body = (await response.json().catch(() => null)) as {
        code?: string;
      } | null;
      code = body?.code ?? '';
    }
    throw new Error(
      failures[code] ??
        'Label gagal diambil. Periksa koneksi Anda, lalu coba lagi.',
    );
  }
  if (!(data instanceof Blob) || (await data.slice(0, 5).text()) !== '%PDF-')
    throw new Error('Dokumen label tidak valid.');
  return data;
}

/** Catat setelah PDF berhasil dibuat, tanpa menunggu konfirmasi printer. */
export async function markLabelPrinted(orderId: string, packageId: string) {
  const { error } = await getSupabaseClient().rpc('mark_label_printed', {
    p_order_id: orderId,
    p_package_id: packageId,
  });
  if (error) throw new Error('Status cetak gagal disimpan. Coba lagi.');
}

export function invalidateLabels(queryClient: QueryClient) {
  // Semua detail, karena status cetak juga berlaku untuk pesanan yang digabung.
  return Promise.all(
    [
      'marketplace-orders',
      'marketplace-order-counts',
      'order-detail',
      'dashboard-summary',
      'packing-queue',
      'packing-counts',
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
  );
}

/** URL dokumen dilepas setelah cukup waktu untuk dibuka dan dicetak. */
export function documentUrl(document: Blob) {
  const url = URL.createObjectURL(document);
  window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  return url;
}
