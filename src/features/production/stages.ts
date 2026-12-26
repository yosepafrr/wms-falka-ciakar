/** Tahap produksi satu baris pesanan, dari yang terberat (ADR-013). */
export const productionStageLabels: Record<string, string> = {
  queue: 'Antrian potong',
  cut: 'Menunggu dijahit',
  sewing: 'Dijahit',
  finishing: 'Finishing',
  ready: 'Siap dipacking',
};

export function productionStageLabel(stage: string | null | undefined) {
  return (stage && productionStageLabels[stage]) ?? 'Diproses';
}
