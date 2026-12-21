import { Navigate, Outlet, useOutletContext } from 'react-router';
import type { Profile } from './RequireProfile';
import { hasWarehouseAccess } from './roles';

/** Halaman operasional gudang. Seller diarahkan ke portalnya sendiri. */
export function RequireWarehouse() {
  const profile = useOutletContext<Profile>();
  if (profile.role === 'seller') return <Navigate replace to="/seller" />;
  return hasWarehouseAccess(profile.role) ? (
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
