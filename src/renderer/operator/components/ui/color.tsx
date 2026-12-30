import { t } from '@shared/i18n';
import { useState } from 'react';
import { Input, NumberInput } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './overlay';
import { cn } from '@/lib/cn';

const PRESETS = ['#FFFFFF', '#ECEAE4', '#F6E7B4', '#F2C94C', '#E8875B', '#B8453C', '#8E5AA8', '#3F6FB5', '#2E8C86', '#4C8A4F', '#2B3440', '#000000'];

/** #RRGGBB or #RRGGBBAA. Opacity is edited as a percentage. */
export function ColorInput({ value, onChange, label, alpha = true, className }: { value: string; onChange: (v: string) => void; label: string; alpha?: boolean; className?: string }) {
  const [text, setText] = useState<string | null>(null);
  const rgb = value.slice(0, 7).toUpperCase();
  const a = value.length === 9 ? parseInt(value.slice(7), 16) / 255 : 1;
  const emit = (hex: string, opacity: number) => onChange(opacity >= 1 ? hex.toUpperCase() : `${hex.toUpperCase()}${Math.round(opacity * 255).toString(16).padStart(2, '0').toUpperCase()}`);
  const commit = () => {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text?.trim() ?? '');
    if (m) emit(`#${m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]}`, a);
    setText(null);
  };
  return (
    <Popover>
      <PopoverTrigger className={cn('field flex items-center gap-2 bg-raised px-1.5', className)} aria-label={`${label}: ${rgb}${a < 1 ? `, ${t('{n}% opaque', { n: Math.round(a * 100) })}` : ''}`}>
        <span className="checker size-4 shrink-0 overflow-hidden rounded-[3px] border border-muted/50"><span className="block size-full" style={{ background: value }} /></span>
        <span className="truncate tabular-nums">{rgb}{a < 1 && <span className="text-muted"> {Math.round(a * 100)}%</span>}</span>
      </PopoverTrigger>
      <PopoverContent className="w-56" aria-label={label}>
        <div className="grid grid-cols-6 gap-1.5">
          {PRESETS.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={c === rgb} onClick={() => emit(c, a)} className="size-7 rounded-sm border border-line aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-ink" style={{ background: c }} />)}
        </div>
        <div className="mt-3 flex gap-1.5">
          <input type="color" aria-label={t('{label}, custom colour', { label })} value={rgb.toLowerCase()} onChange={(e) => emit(e.target.value, a)} className="h-7 w-9 shrink-0 rounded-sm border border-line bg-booth p-0.5" />
          <Input aria-label={t('{label}, hex value', { label })} value={text ?? rgb} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
          {alpha && <NumberInput aria-label={t('{label}, opacity', { label })} className="w-20 shrink-0" value={Math.round(a * 100)} min={0} max={100} step={5} suffix="%" onChange={(v) => emit(rgb, v / 100)} />}
        </div>
      </PopoverContent>
    </Popover>
  );
}
