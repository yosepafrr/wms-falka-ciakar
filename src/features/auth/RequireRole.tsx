import { Navigate, Outlet, useOutletContext } from 'react-router';
import type { Profile } from './RequireProfile';
import {
  hasFinishingAccess,
  hasSewingAccess,
  hasWarehouseAccess,
  isProductionPic,
} from './roles';

/** Halaman operasional gudang. Seller dan PIC diarahkan ke halamannya sendiri. */
export function RequireWarehouse() {
  const profile = useOutletContext<Profile>();
  if (profile.role === 'seller') return <Navigate replace to="/seller" />;
  if (isProductionPic(profile.role))
    return <Navigate replace to="/wms/production" />;
  return hasWarehouseAccess(profile.role) ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to="/access-denied" />
  );
}

/** Produksi terbuka untuk gudang, PIC Hanca, dan PIC Finishing. */
export function RequireProduction({ sewingOnly = false }) {
  const profile = useOutletContext<Profile>();
  const allowed =
    hasSewingAccess(profile.role) ||
    (!sewingOnly && hasFinishingAccess(profile.role));
  return allowed ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to="/access-denied" />
  );
}

/** Portal seller hanya untuk akun dengan role Seller. */
export function RequireSeller() {
  const profile = useOutletContext<Profile>();
  return profile.role === 'seller' ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to="/access-denied" />
  );
}
