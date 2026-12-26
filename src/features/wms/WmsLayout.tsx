import { PackageCheck, Scissors, Undo2, Warehouse } from 'lucide-react';
import { NavLink, Outlet, useOutletContext } from 'react-router';
import type { Profile } from '@/features/auth/RequireProfile';
import { hasWarehouseAccess } from '@/features/auth/roles';

/** Sub tab menu WMS: antrian packing, produksi, stok gudang, dan retur. */
export const wmsTabs = [
  { to: '/wms/packing', label: 'Antrian Packing', Icon: PackageCheck },
  { to: '/wms/production', label: 'Produksi', Icon: Scissors },
  { to: '/wms/stock', label: 'Stok Gudang', Icon: Warehouse },
  { to: '/wms/returns', label: 'Retur', Icon: Undo2 },
] as const;

export function WmsLayout() {
  const profile = useOutletContext<Profile>();
  // PIC hanya memakai Produksi, jadi tidak perlu sub tab.
  if (!hasWarehouseAccess(profile.role)) return <Outlet context={profile} />;

  return (
    <div className="space-y-5">
      <nav
        aria-label="Menu WMS"
        className="-mx-1 flex flex-wrap gap-x-1 border-b"
      >
        {wmsTabs.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className="-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none aria-[current=page]:border-primary aria-[current=page]:text-primary"
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={profile} />
    </div>
  );
}
