import { ReturnWatch } from '@/features/returns/ReturnWatch';

export function SellerReturnsPage() {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Retur Toko Saya</h1>
        <p className="text-sm text-muted-foreground">
          Pantau paket yang kembali ke gudang dan hasil pemeriksaannya.
          Persetujuan dan klaim retur tetap dilakukan di Seller Center.
        </p>
      </div>
      <ReturnWatch forSeller />
    </div>
  );
}
