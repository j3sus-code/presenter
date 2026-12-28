import { Expand, Monitor, MonitorOff, Shrink, TriangleAlert } from 'lucide-react';
import { Button, keepFocus } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlay';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { LiveState } from '@shared/live';
import { output, useLive } from '@/stores/live';

export function outputText(s: LiveState | null): { title: string; detail: string; warn: boolean } {
  const o = s?.output;
  if (!o) return { title: 'Audience display', detail: 'Checking', warn: false };
  if (o.health === 'failed') return { title: 'Display stopped', detail: o.message ?? 'Reopen the audience window', warn: true };
  if (o.health === 'recovering') return { title: 'Display restarting', detail: o.message ?? 'One moment', warn: true };
  if (!o.open) return { title: 'Display closed', detail: o.message ?? 'Opens when you go live', warn: !!o.message || !!s.live };
  return { title: o.displayLabel ?? 'Audience window', detail: o.message ?? `${o.width}×${o.height}, ${o.fullscreen ? 'full screen' : 'in a window'}`, warn: !!o.message };
}

export function DisplayControls() {
  const state = useLive((s) => s.state);
  const displays = useLive((s) => s.displays);
  const open = !!state?.output.open;
  const choose = async (key: string) => { const next = await act(api.live.selectDisplay(key)); if (next) useLive.setState({ displays: next }); };
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Audience display" className="flex flex-col gap-1">
        {displays.map((d) => (
          <button key={d.key} type="button" role="radio" aria-checked={d.selected} onClick={() => void choose(d.key)} data-testid="display-option"
            className={cn('flex items-center gap-3 rounded-sm border border-line px-3 py-2 text-left hover:bg-hover', d.selected && 'border-ink bg-raised')}>
            <Monitor size={18} className="shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1"><span className="block truncate">{d.label}</span><span className="block text-xs text-muted">{d.width}×{d.height}{d.primary && ', main display'}</span></span>
            {d.selected && <span className="text-xs">Selected</span>}
          </button>
        ))}
      </div>
      {displays.length === 1 && <p className="text-xs text-muted">Only one display is connected, so the audience sees a normal window. Connect a projector or TV as an extended display to use it full screen.</p>}
      {state?.output.message && <p role="alert" className="flex gap-2 text-warn"><TriangleAlert size={15} className="mt-px shrink-0" aria-hidden />{state.output.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void output(open ? api.live.closeOutput() : api.live.openOutput())} data-testid="output-toggle">{open ? <MonitorOff size={15} aria-hidden /> : <Monitor size={15} aria-hidden />}{open ? 'Close window' : 'Open window'}</Button>
        <Button disabled={!open} onClick={() => void output(api.live.setFullscreen(!state?.output.fullscreen))} data-testid="output-fullscreen">{state?.output.fullscreen ? <Shrink size={15} aria-hidden /> : <Expand size={15} aria-hidden />}{state?.output.fullscreen ? 'Leave full screen' : 'Full screen'}</Button>
        <Button onClick={() => void attempt(api.live.identifyDisplays())} data-testid="output-identify">Identify</Button>
      </div>
    </div>
  );
}

export function OutputPopover() {
  const state = useLive((s) => s.state);
  const { title, detail, warn } = outputText(state);
  const Icon = warn ? TriangleAlert : state?.output.open ? Monitor : MonitorOff;
  return (
    <Popover>
      <PopoverTrigger {...keepFocus} data-testid="output-status" className="flex h-12 min-w-0 max-w-56 items-center max-[1279px]:max-w-36 gap-2.5 rounded-sm px-2.5 text-left hover:bg-hover data-[state=open]:bg-hover">
        <Icon size={18} className={cn('shrink-0 text-muted', warn && 'text-warn')} aria-hidden />
        <span className="min-w-0"><span className="block truncate font-medium">{title}</span><span className={cn('block truncate text-xs text-muted', warn && 'text-warn')}>{detail}</span></span>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-90"><h2 className="mb-3 text-md font-semibold">Audience display</h2><DisplayControls /></PopoverContent>
    </Popover>
  );
}
