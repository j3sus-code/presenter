import { useEffect, useState } from 'react';
import type { StageTimer, TimerCore } from '@shared/live';

/** "4:05", "1:04:05"; overtime as "+0:42". 5:00 stays for a whole second before 4:59, as on the computer. */
export function clockText(ms: number): string {
  const over = ms <= -1000;
  const s = over ? Math.floor(-ms / 1000) : Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${over ? '+' : ''}${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`;
}
/** Draws again four times a second: cheap, and never more than a blink late. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(timer); }, []);
  return now;
}
export const msLeft = (timer: TimerCore, now: number): number => (timer.endsAt === null ? timer.remainingMs : timer.endsAt - now);
export type TimerPhase = 'normal' | 'warn' | 'over';
export const phaseOf = (timer: StageTimer, ms: number): TimerPhase => (ms <= -1000 ? 'over' : ms <= timer.warnMs ? 'warn' : 'normal');
