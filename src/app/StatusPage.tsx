import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

interface StatusPageProps {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}

export function StatusPage({
  icon: Icon,
  title,
  description,
  children,
}: StatusPageProps) {
  return (
    <main className="grid min-h-svh place-items-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Icon aria-hidden className="size-5" />
          </div>
          <ThemeToggle />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        <div className="mt-6 flex flex-wrap gap-2">{children}</div>
      </div>
    </main>
  );
}
