import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

type SelectProps<T extends string> = Pick<
  React.ComponentProps<typeof SelectPrimitive.Trigger>,
  'id' | 'aria-label' | 'className' | 'disabled'
> & {
  /** Kosong berarti belum dipilih, lalu placeholder yang tampil. */
  value: T | '';
  placeholder?: string;
  options: readonly { value: T; label: string }[];
  onValueChange(value: T): void;
};

export function Select<T extends string>({
  options,
  value,
  placeholder,
  onValueChange,
  disabled,
  className,
  ...triggerProps
}: SelectProps<T>) {
  return (
    <SelectPrimitive.Root
      value={value}
      disabled={disabled}
      onValueChange={(choice) => {
        const option = options.find((item) => item.value === choice);
        if (option) onValueChange(option.value);
      }}
    >
      <SelectPrimitive.Trigger
        {...triggerProps}
        data-slot="select-trigger"
        className={cn(
          'group inline-flex min-h-11 min-w-0 max-w-full items-center justify-between gap-3 rounded-lg border border-input bg-card px-3 py-2 text-left text-sm text-foreground shadow-xs outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-reduce:transition-none data-[state=open]:border-ring',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          data-slot="select-content"
          position="popper"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-h-[min(20rem,var(--radix-select-content-available-height))] w-[min(max(12rem,var(--radix-select-trigger-width)),var(--radix-select-content-available-width))] origin-[var(--radix-select-content-transform-origin)] overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-lg"
        >
          <SelectPrimitive.ScrollUpButton className="grid h-7 shrink-0 place-items-center text-muted-foreground">
            <ChevronUp aria-hidden className="size-4" />
          </SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="min-h-0 p-1.5">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className="relative flex min-h-11 cursor-pointer items-center rounded-md px-3 py-2 pr-9 text-sm outline-none transition-colors duration-150 wrap-anywhere motion-reduce:transition-none data-[highlighted]:bg-muted data-[highlighted]:ring-2 data-[highlighted]:ring-ring data-[highlighted]:ring-inset data-[state=checked]:bg-accent data-[state=checked]:font-medium data-[state=checked]:text-accent-foreground"
              >
                <SelectPrimitive.ItemText>
                  {option.label}
                </SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute top-1/2 right-3 -translate-y-1/2">
                  <Check aria-hidden className="size-4" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="grid h-7 shrink-0 place-items-center text-muted-foreground">
            <ChevronDown aria-hidden className="size-4" />
          </SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
