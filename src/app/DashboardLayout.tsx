import { Suspense, useState, useSyncExternalStore } from 'react';
import { ChevronLeft } from 'lucide-react';
import { NavLink, Outlet, useLocation, useOutletContext } from 'react-router';
import { Button } from '@/components/ui/button';
import type { Profile } from '@/features/auth/RequireProfile';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import {
  hasWarehouseAccess,
  roleLabels,
  type ProfileRole,
} from '@/features/auth/roles';
import { cn } from '@/lib/utils';
import { BottomNavigation } from './BottomNavigation';
import { Brand } from './Brand';
import { BrandMark } from './BrandMark';
import { LoadingState } from './LoadingState';
import { matchesExactly, navigationFor } from './navigation';
import { ThemeToggle } from './ThemeToggle';

const sidebarPreferenceKey = 'wms:sidebar';
const desktopMediaQuery = '(width > 80rem) and (pointer: fine)';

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
  collapsed,
}: {
  role: ProfileRole;
  collapsed: boolean;
}) {
  return (
    <nav aria-label="Navigasi utama" className="space-y-1 px-2.5 py-5">
      {navigationFor(role).map(({ to, label, Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={matchesExactly(to)}
          title={collapsed ? label : undefined}
          className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg py-2.5 pr-2 pl-4 text-sm font-medium text-sidebar-foreground outline-none transition-colors duration-150 hover:bg-sidebar-accent active:bg-sidebar-border focus-visible:ring-2 focus-visible:ring-sidebar-ring motion-reduce:transition-none aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-semibold aria-[current=page]:text-sidebar-accent-foreground"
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
  const [sidebarPreference, setSidebarPreference] = useState(
    readSidebarPreference,
  );
  const isDesktop = useSyncExternalStore(subscribeToDesktop, isDesktopViewport);
  const collapsed = sidebarPreference ?? false;
  const profile = useOutletContext<Profile>();
  const { pathname } = useLocation();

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
        'min-h-svh desktop:grid desktop:grid-cols-[var(--sidebar-width)_minmax(0,1fr)] desktop:motion-safe:transition-[grid-template-columns] desktop:motion-safe:duration-280 desktop:motion-safe:ease-[cubic-bezier(0.2,0,0,1)]',
        collapsed
          ? '[--sidebar-width:4.5rem]'
          : '[--sidebar-width:12.5rem] xl:[--sidebar-width:14rem]',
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
        className="relative z-10 hidden min-w-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground desktop:block"
      >
        <div className="sticky top-0 flex h-svh flex-col">
          <div className="flex min-h-16 min-w-0 shrink-0 items-center overflow-hidden border-b border-sidebar-border px-4">
            <Brand />
          </div>
          <Button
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
        <header className="flex min-h-16 items-center justify-between gap-2 border-b bg-card px-3 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 desktop:hidden">
            <BrandMark className="size-9 shrink-0" />
            <span className="text-sm leading-tight font-semibold">
              WMS FALKA CIAKAR
            </span>
          </div>
          <span className="hidden truncate text-sm font-medium text-muted-foreground desktop:block">
            {profile.display_name ?? roleLabels[profile.role]}
          </span>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {(hasWarehouseAccess(profile.role) ||
              profile.role === 'seller') && (
              <NotificationBell role={profile.role} />
            )}
            <ThemeToggle />
            <SignOutButton className="hidden desktop:inline-flex" />
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto max-w-[90rem] px-4 pt-5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-6 desktop:py-6"
        >
          <Suspense fallback={<LoadingState />}>
            <div key={pathname} className="dashboard-page">
              <Outlet context={profile} />
            </div>
          </Suspense>
        </main>
      </div>
      {!isDesktop && <BottomNavigation role={profile.role} />}
    </div>
  );
}
