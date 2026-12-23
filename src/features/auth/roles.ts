import type { Database } from '@/lib/supabase/database.types';

export type ProfileRole = Database['public']['Enums']['profile_role'];

export const roleLabels: Record<ProfileRole, string> = {
  guest: 'Guest',
  warehouse_admin: 'Admin Gudang',
  owner: 'Owner',
  super_admin: 'Super Admin',
  seller: 'Seller',
  pic_hanca: 'PIC Hanca',
  pic_finishing: 'PIC Finishing',
};

export function hasManagementAccess(role: ProfileRole) {
  return role === 'owner' || role === 'super_admin';
}

export function hasWarehouseAccess(role: ProfileRole) {
  return role === 'warehouse_admin' || hasManagementAccess(role);
}

/** Potong, serahkan ke penjahit, dan setor ke finishing. */
export function hasSewingAccess(role: ProfileRole) {
  return role === 'pic_hanca' || hasWarehouseAccess(role);
}

/** Periksa hasil jahitan. */
export function hasFinishingAccess(role: ProfileRole) {
  return role === 'pic_finishing' || hasWarehouseAccess(role);
}

/** Halaman pertama setelah masuk. */
export function homePath(role: ProfileRole) {
  if (role === 'seller') return '/seller';
  if (role === 'pic_hanca') return '/hanca';
  if (role === 'pic_finishing') return '/wms/production';
  return hasWarehouseAccess(role) ? '/' : '/access-denied';
}
