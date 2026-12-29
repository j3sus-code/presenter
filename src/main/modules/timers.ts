import type { TimerCore } from '../../shared/live';
import { uid } from '../../shared/model';
import { t } from '../../shared/i18n';
import { UserError } from '../core/errors';

const DAY_MS = 86_400_000;

/** Milliseconds left at `now`; below zero once the time has passed. */
export const remainingOf = (timer: TimerCore, now: number): number => (timer.endsAt === null ? timer.remainingMs : timer.endsAt - now);

/** Exactly one of a length and an end time. */
export function newTimer(o: { label: string; durationSec: number | null; endsAt: string | null }, now: number): TimerCore {
  if ((o.durationSec === null) === (o.endsAt === null)) throw new UserError(t('Give the timer either a length or an end time.'));
  const endsAt = o.endsAt === null ? now + o.durationSec! * 1000 : new Date(o.endsAt).getTime();
  if (Number.isNaN(endsAt)) throw new UserError(t('That end time is not valid.'));
  if (endsAt <= now) throw new UserError(t('That end time has already passed.'));
  if (endsAt - now > DAY_MS) throw new UserError(t('A timer can run for 24 hours at most.'));
  return { id: uid(), label: o.label.trim(), endsAt, remainingMs: endsAt - now, durationMs: endsAt - now };
}

export const paused = <T extends TimerCore>(timer: T, now: number): T => (timer.endsAt === null ? timer : { ...timer, endsAt: null, remainingMs: timer.endsAt - now });
export const resumed = <T extends TimerCore>(timer: T, now: number): T => (timer.endsAt === null ? { ...timer, endsAt: now + timer.remainingMs } : timer);

/** Adds time, or takes it away when negative. A timer that may not go below zero counts from zero again once it has finished. */
export function extended<T extends TimerCore>(timer: T, ms: number, now: number, overtime: boolean): T {
  const left = remainingOf(timer, now);
  const next = Math.min(DAY_MS, (overtime ? left : Math.max(0, left)) + ms);
  const remainingMs = overtime ? next : Math.max(0, next);
  return { ...timer, remainingMs, endsAt: timer.endsAt === null ? null : now + remainingMs, durationMs: Math.max(1000, timer.durationMs + ms) };
}
