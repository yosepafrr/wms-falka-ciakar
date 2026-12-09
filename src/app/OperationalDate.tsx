import { CalendarDays } from 'lucide-react';

const operationalDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'full',
  timeZone: 'Asia/Jakarta',
});

export function OperationalDate() {
  return (
    <p className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
      <CalendarDays aria-hidden className="size-4" />
      {operationalDate.format(new Date())}
    </p>
  );
}
