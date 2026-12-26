import {
  ClipboardCheck,
  ClipboardList,
  HandHelping,
  Handshake,
  History,
  House,
  LayoutDashboard,
  Package,
  Scissors,
  Undo2,
  ShoppingBasket,
  Store,
  Users,
  UsersRound,
  Warehouse,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { SewingMachine } from '@/components/icons/SewingMachine';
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
  { to: '/team', label: 'Tim', shortLabel: 'Tim', Icon: UsersRound },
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
  {
    to: '/seller/returns',
    label: 'Retur',
    shortLabel: 'Retur',
    Icon: Undo2,
  },
];

/** Menu PIC tampil semua di bar bawah, jadi Keluar ada di Beranda. */
const hancaNavigation: NavigationItem[] = [
  { to: '/hanca', label: 'Beranda', shortLabel: 'BERANDA', Icon: House },
  { to: '/hanca/cut', label: 'Potong', shortLabel: 'POTONG', Icon: Scissors },
  {
    to: '/hanca/handover',
    label: 'Hanca',
    shortLabel: 'HANCA',
    Icon: ShoppingBasket,
  },
  {
    to: '/hanca/sewing',
    label: 'Jahit',
    shortLabel: 'JAHIT',
    Icon: SewingMachine,
  },
  {
    to: '/hanca/submit',
    label: 'Setor',
    shortLabel: 'SETOR',
    Icon: HandHelping,
  },
];

const finishingNavigation: NavigationItem[] = [
  { to: '/finishing', label: 'Beranda', shortLabel: 'BERANDA', Icon: House },
  {
    to: '/finishing/check',
    label: 'Periksa',
    shortLabel: 'PERIKSA',
    Icon: ClipboardCheck,
  },
  {
    to: '/finishing/rework',
    label: 'Diperbaiki',
    shortLabel: 'DIPERBAIKI',
    Icon: Wrench,
  },
  {
    to: '/finishing/history',
    label: 'Riwayat',
    shortLabel: 'RIWAYAT',
    Icon: History,
  },
];

export function navigationFor(role: ProfileRole) {
  if (role === 'seller') return sellerNavigation;
  if (role === 'pic_hanca') return hancaNavigation;
  if (role === 'pic_finishing') return finishingNavigation;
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
