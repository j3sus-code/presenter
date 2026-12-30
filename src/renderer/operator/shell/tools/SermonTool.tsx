import { Pause, Timer, TriangleAlert } from 'lucide-react';
import { t } from '@shared/i18n';
import type { StageTimer } from '@shared/live';
import { Button } from '@/components/ui/button';
import { Field, NumberInput } from '@/components/ui/input';
import { act, api } from '@/lib/api';
import { parseClock } from '@/lib/format';
import { once } from '@/lib/once';
import { output, useLive } from '@/stores/live';
import { closeTool, patchSermon, useTools } from '@/stores/tools';
import { formatClock, useTimeLeft } from '../../../render/Overlays';
import { LengthInput, TimerControls, TimerFace, ToolPanel } from './parts';

/** "+0:42" once the time is over. */
export const overtimeClock = (ms: number): string => (ms > -1000 ? formatClock(Math.max(0, ms)) : `+${formatClock(-ms - 999)}`);

function Form() {
  const form = useTools((s) => s.sermon);
  const seconds = parseClock(form.length);
  const start = () => once('sermon-timer', async () => {
    if (!seconds) return;
    const next = await act(api.timers.start({ kind: 'stage', label: '', durationSec: seconds, endsAt: null, mode: 'full', doneText: '', themeId: null, warnSec: form.warnMin * 60 }));
    if (next) { await output(Promise.resolve(next)); closeTool(); }
  });
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <p className="text-muted">{t('Only you see this timer. It goes on counting after the time is over.')}</p>
      <Field label={t('Length')}>{(id) => <LengthInput id={id} value={form.length} onChange={(length) => patchSermon({ length })} choices={[20, 30, 40, 50]} testId="sermon-length" />}</Field>
      <Field label={t('Warn this many minutes before the end')} className="w-64">{(id) => <NumberInput id={id} value={form.warnMin} min={0} max={60} onChange={(warnMin) => patchSermon({ warnMin })} data-testid="sermon-warn" />}</Field>
      <Button type="submit" size="md" variant="primary" disabled={!seconds} data-testid="sermon-start">{t('Start timer')}</Button>
    </form>
  );
}

const phaseOf = (timer: StageTimer, ms: number): 'normal' | 'warn' | 'over' => (ms <= -1000 ? 'over' : ms <= timer.warnMs ? 'warn' : 'normal');

function Running({ timer }: { timer: StageTimer }) {
  const ms = useTimeLeft(timer);
  const phase = phaseOf(timer, ms);
  return (
    <>
      <div><p className="text-muted">{{ normal: t('Time left'), warn: t('Nearly over'), over: t('Over time') }[phase]}</p><p className="text-xl font-semibold tabular-nums">{overtimeClock(ms)}</p></div>
      <TimerControls kind="stage" paused={timer.endsAt === null} />
    </>
  );
}

function Face({ timer }: { timer: StageTimer }) {
  const ms = useTimeLeft(timer);
  const paused = timer.endsAt === null;
  const phase = phaseOf(timer, ms);
  const text = paused ? t('Paused') : { normal: t('Sermon'), warn: t('Nearly over'), over: t('Over time') }[phase];
  return <TimerFace name={t('Sermon timer')} icon={paused ? Pause : phase === 'normal' ? Timer : TriangleAlert} text={text} time={overtimeClock(ms)} {...(phase !== 'normal' && { tone: 'warn' as const })} />;
}

/** Read out once when the time is nearly over, and once when it is. */
function PhaseSpoken({ timer }: { timer: StageTimer }) {
  const phase = phaseOf(timer, useTimeLeft(timer));
  return <p role="status" className="sr-only">{phase === 'normal' ? '' : phase === 'warn' ? t('Sermon timer: nearly over') : t('Sermon timer: over time')}</p>;
}

export function SermonTool() {
  const timer = useLive((s) => s.state?.stageTimer ?? null);
  return (
    <>{timer && <PhaseSpoken timer={timer} />}
    <ToolPanel tool="sermon" title={t('Sermon timer')} className="w-46 shrink-0" trigger={timer ? <Face timer={timer} /> : <TimerFace icon={Timer} text={t('Sermon timer')} />}>
      {timer ? <Running timer={timer} /> : <Form />}
    </ToolPanel></>
  );
}
