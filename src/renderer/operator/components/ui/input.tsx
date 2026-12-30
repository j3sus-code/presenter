import { t } from '@shared/i18n';
import { ChevronDown, Search, X } from 'lucide-react';
import { useId, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const Input = ({ className, ...props }: ComponentProps<'input'>) => <input spellCheck={false} className={cn('field', className)} {...props} />;
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => <textarea className={cn('field h-auto resize-y py-1.5 leading-5', className)} {...props} />;

/** Label above a control. The control receives the generated id. */
export function Field({ label, hint, error, className, children }: { label: string; hint?: ReactNode; error?: string | null; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className="truncate text-xs text-muted">{label}</label>
      {children(id)}
      {error ? <p role="alert" className="text-xs text-warn">{error}</p> : hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, className, wrapClass, ...props }: Omit<ComponentProps<'select'>, 'value' | 'onChange'> & { value: T; onChange: (v: T, list: HTMLSelectElement) => void; options: readonly (readonly [T, string])[]; wrapClass?: string }) {
  return (
    <div className={cn('relative min-w-0', wrapClass)}>
      <select value={value} onChange={(e) => onChange(e.target.value as T, e.target)} className={cn('field appearance-none truncate bg-raised pr-7', className)} {...props}>
        {options.map(([v, l]) => <option key={v} value={v} className="bg-raised">{l}</option>)}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

export function SearchInput({ value, onChange, label, className, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <Input aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className="pl-7 pr-7"
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }} {...props} />
      {value && <button type="button" aria-label={t('Clear search')} onClick={() => onChange('')} className="absolute right-0 top-0 grid size-7 place-items-center text-muted hover:text-ink"><X size={14} /></button>}
    </div>
  );
}

/** Commits on Enter, blur or arrow keys, so half-typed numbers never reach the document. */
export function NumberInput({ value, onChange, min, max, step = 1, suffix, className, placeholder, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'step'> & { value: number | null; onChange: (v: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  const [text, setText] = useState<string | null>(null);
  const decimals = step < 1 ? 2 : 0;
  const shown = value === null ? '' : String(Number(value.toFixed(decimals)));
  const clamp = (n: number) => Number(Math.min(max, Math.max(min, n)).toFixed(decimals));
  const commit = () => {
    if (text !== null && text.trim() !== '' && Number.isFinite(Number(text)) && clamp(Number(text)) !== value) onChange(clamp(Number(text)));
    setText(null);
  };
  return (
    <div className={cn('relative min-w-0', className)}>
      <Input inputMode="decimal" role="spinbutton" aria-valuenow={value ?? undefined} aria-valuemin={min} aria-valuemax={max} value={text ?? shown} placeholder={placeholder} className={cn('tabular-nums', suffix && 'pr-6')}
        onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(); e.currentTarget.select(); }
          else if (e.key === 'Escape' && text !== null) { e.stopPropagation(); setText(null); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const base = text !== null && Number.isFinite(Number(text)) ? Number(text) : (value ?? min);
            onChange(clamp(base + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)));
            setText(null);
          }
        }} {...props} />
      {suffix && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">{suffix}</span>}
    </div>
  );
}

/** Text that saves when the operator leaves it; empty values are refused and revert. */
export function CommitInput({ value, onCommit, required, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: string; onCommit: (v: string) => void; required?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const cancelled = useRef(false);
  return (
    <Input {...props} value={text ?? value} onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (!cancelled.current && text !== null && text.trim() !== value && (!required || text.trim())) onCommit(text.trim());
        cancelled.current = false;
        setText(null);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); cancelled.current = true; e.currentTarget.blur(); } }} />
  );
}

export function Range({ value, min = 0, max = 1, step = 0.01, onChange, className, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'step'> & { value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void }) {
  const pct = max > min ? ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100 : 0;
  return <input type="range" className={cn('range w-full', className)} style={{ '--fill': `${pct}%` } as CSSProperties} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} {...props} />;
}
