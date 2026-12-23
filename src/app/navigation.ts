import {
  ClipboardList,
  Handshake,
  LayoutDashboard,
  Package,
  Store,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { hasManagementAccess, type ProfileRole } from '@/features/auth/roles';

export type NavigationItem = {
  to: string;
  label: string;
  /** Label pendek untuk bar bawah di ponsel. */
  shortLabel: string;
  Icon: LucideIcon;
};

const navigation: NavigationItem[] = [
  { to: '/', label: 'Dasbor', shortLabel: 'Dasbor', Icon: LayoutDashboard },
  {
    to: '/orders',
    label: 'Daftar Pesanan',
    shortLabel: 'Pesanan',
    Icon: ClipboardList,
  },
  { to: '/wms', label: 'WMS', shortLabel: 'WMS', Icon: Warehouse },
  {
    to: '/marketplace-stores',
    label: 'Toko Marketplace',
    shortLabel: 'Toko',
    Icon: Store,
  },
  {
    to: '/products',
    label: 'Kelola Produk',
    shortLabel: 'Produk',
    Icon: Package,
  },
  {
    to: '/sellers',
    label: 'Kelola Seller',
    shortLabel: 'Seller',
    Icon: Handshake,
  },
  {
    to: '/users',
    label: 'Kelola Pengguna',
    shortLabel: 'Pengguna',
    Icon: Users,
  },
];

const sellerNavigation: NavigationItem[] = [
  {
    to: '/seller',
    label: 'Pesanan Saya',
    shortLabel: 'Pesanan',
    Icon: ClipboardList,
  },
  {
    to: '/seller/stock',
    label: 'Stok Tersedia',
    shortLabel: 'Stok',
    Icon: Warehouse,
  },
  {
    to: '/seller/products',
    label: 'Produk Saya',
    shortLabel: 'Produk',
    Icon: Package,
  },
];

export function navigationFor(role: ProfileRole) {
  if (role === 'seller') return sellerNavigation;
  return navigation.filter(({ to }) => {
    if (to === '/' || to === '/orders' || to === '/wms') return true;
    if (to === '/users' || to === '/sellers') return role === 'super_admin';
    return hasManagementAccess(role);
  });
}

/** Halaman WMS punya subhalaman, jadi menunya tetap aktif di dalamnya. */
export function matchesExactly(to: string) {
  return to !== '/wms';
}
