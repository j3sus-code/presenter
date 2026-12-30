import { Hourglass, Pause } from 'lucide-react';
import { t } from '@shared/i18n';
import type { Countdown } from '@shared/live';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Segmented } from '@/components/ui/toggle';
import { act, api } from '@/lib/api';
import { parseClock } from '@/lib/format';
import { once } from '@/lib/once';
import { defaultThemeOption, themeOptions } from '@/lib/themes';
import { findTheme, useData } from '@/stores/data';
import { output, useLive } from '@/stores/live';
import { closeTool, patchCountdown, useTools } from '@/stores/tools';
import { formatClock, useTimeLeft } from '../../../render/Overlays';
import { LengthInput, TimerControls, TimerFace, ToolPanel } from './parts';

/** "9:05" → today at that time. null when it is not a time of day. */
export function todayAt(text: string): Date | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(text);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const d = new Date();
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

/** What a time looks like while it is still being typed. */
const PART_OF_TIME = /^\s*\d{0,2}([:.]\d?)?\s*$/;

function Form() {
  const form = useTools((s) => s.countdown);
  const themes = useData((s) => s.themes);
  const defaults = useData((s) => s.settings.defaultThemes);
  const label = form.label ?? t('The service starts in');
  const seconds = form.until === 'length' ? parseClock(form.length) : null;
  const end = form.until === 'time' ? todayAt(form.time) : null;
  const past = !!end && end.getTime() <= Date.now();
  const ready = form.until === 'length' ? !!seconds : !!end && !past;
  const start = () => once('countdown', async () => {
    if (!ready) return;
    const next = await act(api.timers.start({ kind: 'audience', label: label.trim(), durationSec: seconds, endsAt: end?.toISOString() ?? null, mode: form.mode, doneText: form.doneText.trim(), themeId: form.themeId || null, warnSec: 0 }));
    if (next) { await output(Promise.resolve(next)); closeTool(); }
  });
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <Segmented stretch label={t('Count down')} value={form.until} onChange={(until) => patchCountdown({ until })} options={[{ value: 'length', label: t('For a set length') }, { value: 'time', label: t('Until a time'), testId: 'countdown-until-time' }]} />
      {form.until === 'length'
        ? <Field label={t('Length')}>{(id) => <LengthInput id={id} value={form.length} onChange={(length) => patchCountdown({ length })} choices={[1, 3, 5, 10]} testId="countdown-length" />}</Field>
        : <Field label={t('Time today')} error={past ? t('That time has already passed today.') : !PART_OF_TIME.test(form.time) && !end ? t('Write a time such as 10:00.') : null}>{(id) => <Input id={id} className="w-20 tabular-nums" value={form.time} placeholder="10:00" aria-invalid={past || (!!form.time.trim() && !end)} onFocus={(e) => e.target.select()} onChange={(e) => patchCountdown({ time: e.target.value })} onBlur={() => { if (/^\s*\d{1,2}\s*$/.test(form.time)) patchCountdown({ time: `${form.time.trim()}:00` }); }} data-testid="countdown-time" />}</Field>}
      <Field label={t('Words above the time')}>{(id) => <Input id={id} value={label} maxLength={100} onChange={(e) => patchCountdown({ label: e.target.value })} data-testid="countdown-label" />}</Field>
      <Segmented stretch label={t('Size')} value={form.mode} onChange={(mode) => patchCountdown({ mode })} options={[{ value: 'full', label: t('Whole screen') }, { value: 'corner', label: t('In the corner'), testId: 'countdown-corner' }]} />
      {form.mode === 'full' && <Field label={t('Theme')}>{(id) => <Select id={id} value={form.themeId} onChange={(themeId) => patchCountdown({ themeId })} options={[defaultThemeOption(findTheme(themes, defaults.song)), ...themeOptions(themes)]} />}</Field>}
      <Field label={t('Words when the time is up')} hint={t('Empty: the countdown goes away by itself.')}>{(id) => <Input id={id} value={form.doneText} maxLength={200} placeholder={t('Welcome!')} onChange={(e) => patchCountdown({ doneText: e.target.value })} data-testid="countdown-done" />}</Field>
      <Button type="submit" size="md" variant="primary" disabled={!ready} data-testid="countdown-start">{t('Show countdown')}</Button>
    </form>
  );
}

function Running({ countdown: c }: { countdown: Countdown }) {
  const ms = useTimeLeft(c);
  return (
    <>
      <div><p className="truncate text-muted">{ms <= 0 && c.doneText ? c.doneText : c.label}</p><p className="text-xl font-semibold tabular-nums">{formatClock(Math.max(0, ms))}</p></div>
      <p className="text-xs text-muted">{c.mode === 'full' ? t('It fills the audience screen.') : t('It is in the corner of the audience screen.')}</p>
      <TimerControls kind="audience" paused={c.endsAt === null} />
    </>
  );
}

function Face({ countdown: c }: { countdown: Countdown }) {
  const ms = useTimeLeft(c);
  const paused = c.endsAt === null;
  return <TimerFace name={t('Countdown')} icon={paused ? Pause : Hourglass} text={paused ? t('Paused') : ms <= 0 ? t('Time is up') : t('Countdown')} time={formatClock(Math.max(0, ms))} />;
}

export function CountdownTool() {
  const countdown = useLive((s) => s.state?.countdown ?? null);
  return (
    <ToolPanel tool="countdown" title={t('Countdown for the congregation')} className="w-44 shrink-0" trigger={countdown ? <Face countdown={countdown} /> : <TimerFace icon={Hourglass} text={t('Countdown')} />}>
      {countdown ? <Running countdown={countdown} /> : <Form />}
    </ToolPanel>
  );
}
