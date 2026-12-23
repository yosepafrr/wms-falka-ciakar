import { useEffect, useState } from 'react';
import { Ellipsis, type LucideIcon } from 'lucide-react';
import { NavLink, useLocation } from 'react-router';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { ProfileRole } from '@/features/auth/roles';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { cn } from '@/lib/utils';
import { matchesExactly, navigationFor } from './navigation';

/** Tempat kelima dipakai Lainnya, yang juga memuat tombol Keluar. */
const maxItems = 4;
const tabletMediaQuery = '(min-width: 48rem)';

const itemClass =
  'flex min-h-16 w-full min-w-0 flex-col items-center justify-center gap-1 text-xs font-medium text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset';

function ItemContent({
  Icon,
  label,
  active,
}: {
  Icon: LucideIcon;
  label: string;
  active: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          'grid h-7 w-12 place-items-center rounded-full transition-colors duration-150 motion-reduce:transition-none',
          active && 'bg-sidebar-accent text-sidebar-accent-foreground',
        )}
      >
        <Icon aria-hidden className="size-5" />
      </span>
      <span
        className={cn(
          'max-w-full truncate px-1 leading-tight',
          active && 'font-semibold text-sidebar-accent-foreground',
        )}
      >
        {label}
      </span>
    </>
  );
}

/** Navigasi utama di ponsel. Mulai lebar tablet, sidebar yang dipakai. */
export function BottomNavigation({ role }: { role: ProfileRole }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { pathname } = useLocation();
  const items = navigationFor(role);
  // Menu PIC tampil semua. Tombol Keluar-nya ada di Beranda.
  const showMore = role !== 'pic_hanca' && role !== 'pic_finishing';
  const visible = showMore ? items.slice(0, maxItems) : items;
  const more = showMore ? items.slice(maxItems) : [];

  useEffect(() => {
    const media = window.matchMedia(tabletMediaQuery);
    function closeOnTablet(event: MediaQueryListEvent) {
      if (event.matches) setMoreOpen(false);
    }
    media.addEventListener('change', closeOnTablet);
    return () => media.removeEventListener('change', closeOnTablet);
  }, []);

  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex">
        {visible.map(({ to, shortLabel, Icon }) => (
          <li key={to} className="min-w-0 flex-1">
            <NavLink to={to} end={matchesExactly(to)} className={itemClass}>
              {({ isActive }) => (
                <ItemContent Icon={Icon} label={shortLabel} active={isActive} />
              )}
            </NavLink>
          </li>
        ))}
        {showMore && (
          <li className="min-w-0 flex-1">
            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
              <SheetTrigger className={itemClass}>
                <ItemContent
                  Icon={Ellipsis}
                  label="Lainnya"
                  active={more.some(({ to }) => to === pathname)}
                />
              </SheetTrigger>
              <SheetContent
                side="bottom"
                aria-describedby={undefined}
                className="gap-2 rounded-t-2xl px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
              >
                <SheetTitle className="flex min-h-11 items-center">
                  Menu lainnya
                </SheetTitle>
                {more.length > 0 && (
                  <ul>
                    {more.map(({ to, label, Icon }) => (
                      <li key={to}>
                        <NavLink
                          to={to}
                          end={matchesExactly(to)}
                          onClick={() => setMoreOpen(false)}
                          className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors duration-150 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:bg-secondary motion-reduce:transition-none aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:text-accent-foreground"
                        >
                          <Icon aria-hidden className="size-5 shrink-0" />
                          {label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
                <div className={cn(more.length > 0 && 'border-t pt-2')}>
                  <SignOutButton
                    variant="ghost"
                    className="min-h-12 w-full justify-start gap-3 rounded-lg px-3 has-[>svg]:px-3 [&_svg]:size-5!"
                  />
                </div>
              </SheetContent>
            </Sheet>
          </li>
        )}
      </ul>
    </nav>
  );
}
