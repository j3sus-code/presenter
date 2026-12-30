import { Check } from 'lucide-react';
import { Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { keepFocus } from './button';
import { Tip } from './overlay';

export function Switch({ checked, onChange, label, hint, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; testId?: string }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block py-1 leading-5">{label}</label>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <RSwitch.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} data-testid={testId}
        className="mt-1 h-5 w-9 shrink-0 rounded-full border border-line bg-booth transition-colors disabled:opacity-40 data-[state=checked]:border-ink data-[state=checked]:bg-ink">
        <RSwitch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-muted transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-booth" />
      </RSwitch.Root>
    </div>
  );
}

export function Checkbox({ checked, onChange, label, className, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; className?: string; disabled?: boolean; testId?: string }) {
  const id = useId();
  return (
    <div className={cn('flex min-h-7 items-center gap-2', className)}>
      <RCheckbox.Root id={id} data-testid={testId} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} className="grid size-4 shrink-0 place-items-center rounded-sm border border-muted bg-booth data-[state=checked]:border-ink data-[state=checked]:bg-ink">
        <RCheckbox.Indicator><Check size={12} strokeWidth={3} className="text-booth" /></RCheckbox.Indicator>
      </RCheckbox.Root>
      <label htmlFor={id} className="min-w-0 truncate">{label}</label>
    </div>
  );
}

/** A row of mutually exclusive buttons. Icon options must have a label. */
export function Segmented<T extends string>({ value, onChange, options, label, className, stretch }: {
  value: T | null; onChange: (v: T) => void; label: string; className?: string; stretch?: boolean; options: { value: T; label: string; icon?: ReactNode; testId?: string }[];
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex h-7 rounded-sm border border-line bg-booth p-px', stretch && 'flex w-full', className)}>
      {options.map((o) => {
        const btn = (
          <button key={o.value} type="button" aria-pressed={value === o.value} aria-label={o.label} data-testid={o.testId} onClick={() => onChange(o.value)} {...keepFocus}
            className={cn('flex min-w-7 items-center justify-center gap-1.5 truncate rounded-[3px] px-2 text-muted transition-colors hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink', stretch && 'min-w-fit flex-1', o.icon && 'px-1.5')}>
            {o.icon ?? o.label}
          </button>
        );
        return o.icon ? <Tip key={o.value} label={o.label}>{btn}</Tip> : btn;
      })}
    </div>
  );
}
