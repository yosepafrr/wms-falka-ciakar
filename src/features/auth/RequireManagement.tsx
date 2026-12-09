import { Navigate, Outlet, useOutletContext } from 'react-router';
import type { Profile } from './RequireProfile';
import { hasManagementAccess } from './roles';

export function RequireManagement({ superAdminOnly = false }) {
  const profile = useOutletContext<Profile>();
  const allowed = superAdminOnly
    ? profile.role === 'super_admin'
    : hasManagementAccess(profile.role);

  return allowed ? (
    <Outlet context={profile} />
  ) : (
    <Navigate replace to="/access-denied" />
  );
}
