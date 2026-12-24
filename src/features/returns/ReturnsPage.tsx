import { ReceiveReturn } from './ReceiveReturn';
import { ReturnWatch } from './ReturnWatch';

export function ReturnsPage() {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Retur</h1>
        <p className="text-sm text-muted-foreground">
          Scan paket yang kembali untuk memeriksa isinya, dan pantau paket yang
          belum sampai ke gudang.
        </p>
      </div>
      <ReceiveReturn />
      <ReturnWatch />
    </div>
  );
}
