import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCloseManualOrder } from './manual-order';

/** Pembatalan pesanan manual sebelum dipacking. Alasan wajib diisi. */
export function ManualCancelForm({
  orderId,
  onDone,
}: {
  orderId: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState<string>();
  const cancel = useCloseManualOrder(orderId, () => {
    toast.success('Pesanan manual dibatalkan.');
    onDone();
  });
  const id = `manual-cancel-reason-${orderId}`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = reason.trim();
    setValidation(note ? undefined : 'Alasan pembatalan wajib diisi.');
    if (note) cancel.mutate(note);
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-xl border bg-card p-4"
    >
      <div className="space-y-2">
        <Label htmlFor={id}>Alasan pembatalan</Label>
        <Input
          id={id}
          autoFocus
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {(validation ?? cancel.error) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation ?? cancel.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={cancel.isPending}>
          {cancel.isPending ? 'Menyimpan…' : 'Ya, batalkan pesanan'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={cancel.isPending}
          onClick={onDone}
        >
          Kembali
        </Button>
      </div>
    </form>
  );
}
