/** Pieces shared by the panels of the strip above the live bar. */
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '@shared/i18n';
import type { TimerKind } from '@shared/live';
import { Minus, Pause, Play, Plus, Square } from 'lucide-react';
import { Button, keepFocus } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock, parseClock } from '@/lib/format';
import { noteClosed } from '@/lib/overlays';
import { output } from '@/stores/live';
import { closeTool, openTool, useTools, type Tool } from '@/stores/tools';

/** A button of the strip and the panel it opens. The button keeps its size whatever it says. */
export function ToolPanel({ tool, title, label, className, trigger, children }: { tool: Tool; title: string; /** Only where the button's own words are not enough. */ label?: string; className?: string; trigger: ReactNode; children: ReactNode }) {
  const open = useTools((s) => s.open === tool);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  // A button that takes itself away, such as Stop, must not take the focus with it.
  useEffect(() => {
    if (!panel) return;
    const mo = new MutationObserver(() => { if (document.activeElement === document.body) panel.focus({ preventScroll: true }); });
    mo.observe(panel, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [panel]);
  // Another button of the strip switches panels with its own click: nothing here may close or take the focus back first.
  const stay = (e: Event) => { if (e.target instanceof Element && e.target.closest('[data-tool]')) e.preventDefault(); };
  return (
    <Popover open={open} onOpenChange={(o) => { if (o) openTool(tool); else if (useTools.getState().open === tool) closeTool(); }}>
      <PopoverTrigger {...keepFocus} data-tool={tool} aria-label={label} data-testid={`tool-${tool}`} className={cn('flex h-11 min-w-0 items-center gap-2 rounded-sm px-2.5 text-left hover:bg-hover data-[state=open]:bg-hover', className)}>{trigger}</PopoverTrigger>
      <PopoverContent ref={setPanel} data-side-panel tabIndex={-1} onInteractOutside={stay} onCloseAutoFocus={(e) => { if (useTools.getState().open) e.preventDefault(); }} side="top" align="start" className="flex max-h-[calc(100vh-150px)] w-96 flex-col gap-3 overflow-y-auto" aria-label={title} data-testid={`panel-${tool}`}>
        <h2 className="text-md font-semibold">{title}</h2>
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** After a button of the strip has taken itself away: the keyboard goes on at the tool it belonged to, and a second Enter does nothing. */
export function focusTool(tool: Tool): void {
  setTimeout(() => {
    const now = document.activeElement;
    if (now && now !== document.body && now.id !== 'main') return;
    noteClosed();
    document.querySelector<HTMLElement>(`[data-tool=${tool}]`)?.focus({ preventScroll: true });
  }, 30);
}

/** Icon, words and time of a timer in the strip. */
export function TimerFace({ icon: Icon, name, text, time, tone }: { icon: LucideIcon; /** Which timer this is, for screen readers, when the text gives its state. */ name?: string; text: string; time?: string; tone?: 'warn' }) {
  return (
    <>
      <Icon size={17} className={cn('shrink-0 text-muted', tone && 'text-warn')} aria-hidden />
      {name && name !== text && <span className="sr-only">{name}: </span>}
      <span className={cn('min-w-0 flex-1 truncate', tone && 'text-warn')}>{text}</span>
      {time && <span className={cn('shrink-0 text-md font-semibold tabular-nums', tone && 'text-warn')}>{time}</span>}
    </>
  );
}

export function TimerControls({ kind, paused }: { kind: TimerKind; paused: boolean }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Timer controls')}>
      <Button size="md" repeat aria-label={t('Take one minute away')} onClick={() => void output(api.timers.add(kind, -60))} data-testid={`${kind}-timer-minus`}><Minus size={14} aria-hidden />{t('1 min')}</Button>
      <Button size="md" repeat aria-label={t('Add one minute')} onClick={() => void output(api.timers.add(kind, 60))} data-testid={`${kind}-timer-plus`}><Plus size={14} aria-hidden />{t('1 min')}</Button>
      <Button size="md" repeat className="flex-1" onClick={() => void output(paused ? api.timers.resume(kind) : api.timers.pause(kind))} data-testid={`${kind}-timer-pause`}>{paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{paused ? t('Continue') : t('Pause')}</Button>
      <Button size="md" onClick={() => void output(api.timers.stop(kind))} data-testid={`${kind}-timer-stop`}><Square size={13} aria-hidden />{t('Stop')}</Button>
    </div>
  );
}

/** A length as "5:00"; a bare number means minutes. Quick choices underneath. */
export function LengthInput({ id, value, onChange, choices, testId }: { id: string; value: string; onChange: (v: string) => void; choices: number[]; testId: string }) {
  const [bad, setBad] = useState(false);
  const commit = () => { const sec = parseClock(value); setBad(!sec); if (sec) onChange(clock(sec)); };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        <Input id={id} value={value} aria-invalid={bad} title={t('Minutes, or minutes:seconds')} className="w-20 tabular-nums" onFocus={(e) => e.target.select()} onChange={(e) => { setBad(false); onChange(e.target.value); }} onBlur={commit} data-testid={testId} />
        {choices.map((min) => <Button key={min} variant="ghost" className="px-1.5 tabular-nums" aria-pressed={value === clock(min * 60)} onClick={() => { setBad(false); onChange(clock(min * 60)); }}>{t('{n} min', { n: min })}</Button>)}
      </div>
      {bad && <p role="alert" className="text-xs text-warn">{t('Write minutes, or minutes:seconds, such as 5:30.')}</p>}
    </div>
  );
}
