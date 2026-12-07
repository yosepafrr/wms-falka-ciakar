import { LoaderCircle } from 'lucide-react';

export function LoadingState() {
  return (
    <div
      role="status"
      className="flex min-h-48 items-center justify-center gap-2 px-4 text-sm text-muted-foreground"
    >
      <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
      Memuat halaman…
    </div>
  );
}
