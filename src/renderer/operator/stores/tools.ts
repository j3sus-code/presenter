/** Which of the small panels above the live bar is open, and what was last typed in them. */
import { create } from 'zustand';
import type { LiveMessage } from '@shared/live';

export type Tool = 'message' | 'countdown' | 'sermon' | 'music';
export interface MessageForm { text: string; position: LiveMessage['position']; style: LiveMessage['style']; durationSec: number | null }
/** label and doneText null = the standard words in the current language. */
export interface CountdownForm { until: 'length' | 'time'; length: string; time: string; label: string | null; mode: 'full' | 'corner'; themeId: string; doneText: string }
export interface SermonForm { length: string; warnMin: number }

interface Tools { open: Tool | null; message: MessageForm; countdown: CountdownForm; sermon: SermonForm }
export const useTools = create<Tools>(() => ({
  open: null,
  message: { text: '', position: 'bottom', style: 'bar', durationSec: 30 },
  countdown: { until: 'length', length: '5:00', time: '', label: null, mode: 'full', themeId: '', doneText: '' },
  sermon: { length: '30:00', warnMin: 5 },
}));

export const openTool = (tool: Tool): void => useTools.setState({ open: tool });
export const closeTool = (): void => useTools.setState({ open: null });
export const patchMessage = (p: Partial<MessageForm>): void => useTools.setState((s) => ({ message: { ...s.message, ...p } }));
export const patchCountdown = (p: Partial<CountdownForm>): void => useTools.setState((s) => ({ countdown: { ...s.countdown, ...p } }));
export const patchSermon = (p: Partial<SermonForm>): void => useTools.setState((s) => ({ sermon: { ...s.sermon, ...p } }));

/** Opens the countdown filled in for this start. Nothing reaches the audience until it is started there. */
export function countdownTo(start: Date): void {
  const two = (n: number) => String(n).padStart(2, '0');
  useTools.setState((s) => ({ open: 'countdown', countdown: { ...s.countdown, until: 'time', time: `${two(start.getHours())}:${two(start.getMinutes())}`, label: null } }));
}
/** The panel counts to a time of today, so only a start later today can be offered. */
export const canCountTo = (start: Date): boolean => start.getTime() > Date.now() && start.toDateString() === new Date().toDateString();
