import {
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ChevronLeft,
  ClipboardList,
  Handshake,
  LayoutDashboard,
  Menu,
  Package,
  PackageCheck,
  Scissors,
  Store,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useOutletContext } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { Profile } from '@/features/auth/RequireProfile';
import { SignOutButton } from '@/features/auth/SignOutButton';
import {
  hasManagementAccess,
  roleLabels,
  type ProfileRole,
} from '@/features/auth/roles';
import { cn } from '@/lib/utils';
import { Brand } from './Brand';
import { LoadingState } from './LoadingState';
import { ThemeToggle } from './ThemeToggle';

const navigation = [
  { to: '/', label: 'Dasbor', Icon: LayoutDashboard },
  { to: '/orders', label: 'Daftar Pesanan', Icon: ClipboardList },
  { to: '/packing', label: 'Antrian Packing', Icon: PackageCheck },
  { to: '/production', label: 'Produksi', Icon: Scissors },
  { to: '/stock', label: 'Stok Gudang', Icon: Warehouse },
  { to: '/marketplace-stores', label: 'Toko Marketplace', Icon: Store },
  { to: '/products', label: 'Kelola Produk', Icon: Package },
  { to: '/sellers', label: 'Kelola Seller', Icon: Handshake },
  { to: '/users', label: 'Kelola Pengguna', Icon: Users },
];

const sellerNavigation = [
  { to: '/seller', label: 'Pesanan Toko Saya', Icon: ClipboardList },
  { to: '/seller/stock', label: 'Stok Tersedia', Icon: Warehouse },
];

const sidebarPreferenceKey = 'wms:sidebar';
const tabletMediaQuery = '(min-width: 48rem)';
const desktopMediaQuery = '(min-width: 64rem)';

function subscribeToDesktop(callback: () => void) {
  const media = window.matchMedia(desktopMediaQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

function isDesktopViewport() {
  return window.matchMedia(desktopMediaQuery).matches;
}

function readSidebarPreference() {
  try {
    const saved = window.localStorage.getItem(sidebarPreferenceKey);
    if (saved === 'collapsed') return true;
    if (saved === 'expanded') return false;
  } catch {
    // Pengaturan tetap bisa digunakan ketika penyimpanan browser diblokir.
  }
  return null;
}

function DashboardNavigation({
  role,
  collapsed = false,
  onNavigate,
}: {
  role: ProfileRole;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Navigasi utama" className="space-y-1 px-2.5 py-5">
      {(role === 'seller' ? sellerNavigation : navigation)
        .filter(({ to }) => {
          if (role === 'seller') return true;
          if (['/orders', '/packing', '/production', '/stock'].includes(to))
            return true;
          if (to === '/users' || to === '/sellers')
            return role === 'super_admin';
          return hasManagementAccess(role);
        })
        .map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            onClick={onNavigate}
            title={collapsed ? label : undefined}
            className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg py-2.5 pr-2 pl-4 text-sm font-medium text-sidebar-foreground/85 outline-none transition-colors duration-150 hover:bg-sidebar-accent active:bg-sidebar-border focus-visible:ring-2 focus-visible:ring-sidebar-ring motion-reduce:transition-none aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            <span className="sidebar-label min-w-0 overflow-hidden whitespace-nowrap">
              {label}
            </span>
          </NavLink>
        ))}
    </nav>
  );
}

export function DashboardLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarPreference, setSidebarPreference] = useState(
    readSidebarPreference,
  );
  const isDesktop = useSyncExternalStore(subscribeToDesktop, isDesktopViewport);
  const collapsed = sidebarPreference ?? !isDesktop;
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const profile = useOutletContext<Profile>();
  const { pathname } = useLocation();

  useEffect(() => {
    const media = window.matchMedia(tabletMediaQuery);
    function closeDrawerOnTablet(event: MediaQueryListEvent) {
      if (event.matches) setMenuOpen(false);
    }

    media.addEventListener('change', closeDrawerOnTablet);
    return () => media.removeEventListener('change', closeDrawerOnTablet);
  }, []);

  function toggleSidebar() {
    const next = !collapsed;
    setSidebarPreference(next);
    try {
      window.localStorage.setItem(
        sidebarPreferenceKey,
        next ? 'collapsed' : 'expanded',
      );
    } catch {
      // Pilihan tetap aktif selama halaman ini terbuka.
    }
  }

  return (
    <div
      className={cn(
        'min-h-svh md:grid md:grid-cols-[var(--sidebar-width)_minmax(0,1fr)] md:motion-safe:transition-[grid-template-columns] md:motion-safe:duration-280 md:motion-safe:ease-[cubic-bezier(0.2,0,0,1)]',
        collapsed
          ? '[--sidebar-width:4.5rem]'
          : '[--sidebar-width:12rem] xl:[--sidebar-width:15rem]',
      )}
    >
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary p-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Langsung ke konten
      </a>
      <aside
        data-collapsed={collapsed}
        className="relative z-10 hidden min-w-0 bg-sidebar text-sidebar-foreground md:block"
      >
        <div className="sticky top-0 flex h-svh flex-col">
          <div className="flex min-h-16 min-w-0 shrink-0 items-center overflow-hidden border-b border-sidebar-border px-4">
            <Brand inverted />
          </div>
          <Button
            ref={sidebarToggle}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            aria-controls="dashboard-sidebar-navigation"
            aria-expanded={!collapsed}
            onClick={toggleSidebar}
            className="group absolute top-1/2 right-0 z-10 translate-x-1/2 -translate-y-1/2 rounded-full text-primary hover:bg-transparent hover:text-primary"
          >
            <span className="grid size-9 place-items-center rounded-full border border-input bg-card shadow-sm motion-safe:transition-colors group-hover:bg-accent group-active:bg-secondary">
              <ChevronLeft
                aria-hidden
                className={cn(
                  'size-4 motion-safe:transition-transform motion-safe:duration-280 motion-safe:ease-[cubic-bezier(0.2,0,0,1)]',
                  collapsed && 'rotate-180',
                )}
              />
            </span>
          </Button>
          <div
            id="dashboard-sidebar-navigation"
            className="min-h-0 overflow-y-auto"
          >
            <DashboardNavigation role={profile.role} collapsed={collapsed} />
          </div>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex min-h-16 items-center justify-between gap-2 border-b bg-card px-3 sm:gap-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-1 sm:gap-3 md:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Buka navigasi"
                >
                  <Menu aria-hidden />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                aria-describedby={undefined}
                showCloseButton={false}
                className="w-64 gap-0 border-sidebar-border bg-sidebar text-sidebar-foreground"
                onCloseAutoFocus={(event) => {
                  if (window.matchMedia(tabletMediaQuery).matches) {
                    event.preventDefault();
                    sidebarToggle.current?.focus();
                  }
                }}
              >
                <div className="flex items-center justify-between gap-2 border-b border-sidebar-border p-4">
                  <SheetTitle className="sr-only">Navigasi gudang</SheetTitle>
                  <Brand inverted />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring"
                    onClick={() => setMenuOpen(false)}
                    aria-label="Tutup navigasi"
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                <div className="min-h-0 overflow-y-auto">
                  <DashboardNavigation
                    role={profile.role}
                    onNavigate={() => setMenuOpen(false)}
                  />
                </div>
              </SheetContent>
            </Sheet>
            <span className="truncate font-semibold">Falka Ciakar</span>
          </div>
          <span className="hidden truncate text-sm font-medium text-muted-foreground md:block">
            {profile.display_name ?? roleLabels[profile.role]}
          </span>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-10 lg:py-10"
        >
          <Suspense fallback={<LoadingState />}>
            <div key={pathname} className="dashboard-page">
              <Outlet context={profile} />
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
