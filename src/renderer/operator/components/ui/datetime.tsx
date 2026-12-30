/**
 * Dates and times. Chromium has no Mongolian for its own date fields and would show "mm/dd/yyyy" and "PM",
 * so in Mongolian these are plain fields with a small calendar. In English they are the usual ones.
 */
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { language, t } from '@shared/i18n';
import { cn } from '@/lib/cn';
import { monthName, parseDate, weekdayLetters } from '@/lib/format';
import { Button, IconButton } from './button';
import { Input } from './input';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from './overlay';

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void };
const two = (n: number | string) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** "2026.12.30", "2026-12-30" or "2026/12/30" → "2026-12-30". null when there is no such day. */
export function readDate(text: string): string | null {
  const m = /^\s*(\d{4})[-./\s]+(\d{1,2})[-./\s]+(\d{1,2})\.?\s*$/.exec(text);
  if (!m) return null;
  const iso = `${m[1]}-${two(m[2]!)}-${two(m[3]!)}`;
  const d = parseDate(iso);
  return !Number.isNaN(d.getTime()) && isoOf(d) === iso ? iso : null;
}
/** "9:05" or "9.05" → "09:05". */
export function readTime(text: string): string | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(text);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${two(m[1]!)}:${m[2]}` : null;
}

/** Shows a value in its written form and takes it over when the field is left. An unreadable entry goes back to what it was. */
function Written({ shown, read, onChange, ...props }: Omit<ComponentProps<'input'>, 'onChange' | 'value'> & { shown: string; read: (text: string) => string | null; onChange: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null) { const v = text.trim() ? read(text) : ''; if (v !== null) onChange(v); setText(null); } };
  return <Input {...props} value={text ?? shown} aria-invalid={props['aria-invalid'] ?? (!!text?.trim() && read(text) === null)} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />;
}

function Calendar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [month, setMonth] = useState(() => { const d = value ? parseDate(value) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const move = (by: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  const lead = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const today = isoOf(new Date());
  return (
    <>
      <div className="mb-2 flex items-center"><IconButton repeat icon={ChevronLeft} label={t('Previous month')} onClick={() => move(-1)} /><p className="flex-1 text-center font-semibold" aria-live="polite">{monthName(month)}</p><IconButton repeat icon={ChevronRight} label={t('Next month')} onClick={() => move(1)} /></div>
      <div className="grid grid-cols-7 gap-0.5 text-center tabular-nums">
        {weekdayLetters().map((d) => <span key={d} className="text-xs text-muted">{d}</span>)}
        {Array.from({ length: days }, (_, i) => {
          const iso = isoOf(new Date(month.getFullYear(), month.getMonth(), i + 1));
          return <PopoverClose key={iso} aria-pressed={iso === value} aria-current={iso === today ? 'date' : undefined} onClick={() => onChange(iso)} style={i ? undefined : { gridColumnStart: lead + 1 }} className={cn('h-7 rounded-sm hover:bg-hover aria-pressed:bg-ink aria-pressed:text-booth', iso === today && 'font-semibold underline underline-offset-2')}>{i + 1}</PopoverClose>;
        })}
      </div>
    </>
  );
}

export function DateInput({ value, onChange, className, ...props }: Props) {
  if (language() !== 'mn') return <Input type="date" value={value} onChange={(e) => onChange(e.target.value)} className={className} {...props} />;
  return (
    <span className={cn('flex min-w-0', className)}>
      <Written {...props} shown={value.replaceAll('-', '.')} read={readDate} onChange={onChange} placeholder={t('year.month.day')} className="rounded-r-none tabular-nums" />
      <Popover><PopoverTrigger asChild><Button size="icon" className="rounded-l-none border-l-0" aria-label={t('Open the calendar')} disabled={props.disabled}><CalendarDays size={14} aria-hidden /></Button></PopoverTrigger><PopoverContent align="end" className="w-60"><Calendar value={value} onChange={onChange} /></PopoverContent></Popover>
    </span>
  );
}
export function TimeInput({ value, onChange, className, ...props }: Props) {
  if (language() !== 'mn') return <Input type="time" value={value} onChange={(e) => onChange(e.target.value)} className={className} {...props} />;
  return <Written {...props} shown={value} read={readTime} onChange={onChange} placeholder="10:00" className={cn('tabular-nums', className)} />;
}
/** value and onChange use local "YYYY-MM-DDTHH:MM", like the browser's own field. */
export function DateTimeInput({ value, onChange, id, ...props }: Props) {
  if (language() !== 'mn') return <Input id={id} type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} {...props} />;
  const [day = '', time = ''] = value.split('T');
  return (
    <span className="flex min-w-0 gap-1">
      <DateInput id={id} {...props} value={day} onChange={(d) => onChange(d ? `${d}T${time || '00:00'}` : '')} className="min-w-0 flex-1" />
      <TimeInput aria-label={t('Time')} {...props} disabled={!day} value={time} onChange={(v) => onChange(`${day}T${v || '00:00'}`)} className="w-14 shrink-0 px-1.5" />
    </span>
  );
}
