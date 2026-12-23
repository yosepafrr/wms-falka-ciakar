import { Navigate, Outlet, useOutletContext } from 'react-router';
import type { Profile } from './RequireProfile';
import {
  hasFinishingAccess,
  hasSewingAccess,
  hasWarehouseAccess,
  homePath,
} from './roles';

/** Halaman operasional gudang. Seller dan PIC diarahkan ke halamannya sendiri. */
export function RequireWarehouse() {
  const profile = useOutletContext<Profile>();
  return hasWarehouseAccess(profile.role) ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to={homePath(profile.role)} />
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

/** Beranda dan menu khusus satu role PIC. */
export function RequirePic({ role }: { role: 'pic_hanca' | 'pic_finishing' }) {
  const profile = useOutletContext<Profile>();
  return profile.role === role ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to={homePath(profile.role)} />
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
