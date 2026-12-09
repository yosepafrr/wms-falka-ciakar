import { Suspense, useState } from 'react';
import { LayoutDashboard, Menu, Package, Store, Users, X } from 'lucide-react';
import { NavLink, Outlet, useOutletContext } from 'react-router';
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
import { Brand } from './Brand';
import { LoadingState } from './LoadingState';

const navigation = [
  { to: '/', label: 'Dasbor', Icon: LayoutDashboard },
  { to: '/marketplace-stores', label: 'Toko Marketplace', Icon: Store },
  { to: '/products', label: 'Kelola Produk', Icon: Package },
  { to: '/users', label: 'Kelola Pengguna', Icon: Users },
];

function DashboardNavigation({
  role,
  onNavigate,
}: {
  role: ProfileRole;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Navigasi utama" className="space-y-1 px-4 py-5">
      {navigation
        .filter(({ to }) => {
          if (to === '/') return true;
          if (to === '/users') return role === 'super_admin';
          return hasManagementAccess(role);
        })
        .map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            onClick={onNavigate}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground/85 outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            {to === '/' && role === 'warehouse_admin'
              ? 'Daftar Pesanan'
              : label}
          </NavLink>
        ))}
    </nav>
  );
}

export function DashboardLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const profile = useOutletContext<Profile>();

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary p-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Langsung ke konten
      </a>
      <aside className="hidden bg-sidebar text-sidebar-foreground lg:block">
        <div className="sticky top-0">
          <div className="border-b border-sidebar-border p-5">
            <Brand inverted />
          </div>
          <DashboardNavigation role={profile.role} />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex min-h-16 items-center justify-between gap-4 border-b bg-card px-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-3 lg:hidden">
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
                <DashboardNavigation
                  role={profile.role}
                  onNavigate={() => setMenuOpen(false)}
                />
              </SheetContent>
            </Sheet>
            <span className="truncate font-semibold">Falka Ciakar</span>
          </div>
          <span className="hidden truncate text-sm font-medium text-muted-foreground lg:block">
            {profile.display_name ?? roleLabels[profile.role]}
          </span>
          <SignOutButton />
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-10 lg:py-10"
        >
          <Suspense fallback={<LoadingState />}>
            <Outlet context={profile} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
