import { Warehouse } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Brand({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-lg',
          inverted
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'bg-primary text-primary-foreground',
        )}
      >
        <Warehouse aria-hidden className="size-5" />
      </span>
      <span className="sidebar-label min-w-0 overflow-hidden font-semibold tracking-tight whitespace-nowrap">
        Falka Ciakar
      </span>
    </div>
  );
}
