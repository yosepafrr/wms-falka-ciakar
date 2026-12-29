import { PackageOpen } from 'lucide-react';

export function BundleBadge({ count }: { count?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-bold text-primary-foreground">
      <PackageOpen aria-hidden className="size-4" />
      BOM Paket{count !== undefined && ' · ' + count + ' varian'}
    </span>
  );
}
