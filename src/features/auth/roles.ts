import type { Database } from '@/lib/supabase/database.types';

export type ProfileRole = Database['public']['Enums']['profile_role'];

export const roleLabels: Record<ProfileRole, string> = {
  guest: 'Guest',
  warehouse_admin: 'Admin Gudang',
  owner: 'Owner',
  super_admin: 'Super Admin',
  seller: 'Seller',
};

export function hasManagementAccess(role: ProfileRole) {
  return role === 'owner' || role === 'super_admin';
}

export function hasWarehouseAccess(role: ProfileRole) {
  return role === 'warehouse_admin' || hasManagementAccess(role);
}
