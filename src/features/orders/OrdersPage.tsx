import { OperationalDate } from '@/app/OperationalDate';
import { OrderList } from './OrderList';

export function OrdersPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Daftar Pesanan
        </h1>
        <OperationalDate />
      </div>
      <OrderList />
    </div>
  );
}
