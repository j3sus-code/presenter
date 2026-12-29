import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveCommandSchema } from '../../shared/contract';
import type { LiveState } from '../../shared/live';
import { themeSchema } from '../../shared/model';
import type { Resumable } from './live';

export type SavedSession = Resumable & { savedAt: string };
const timer = { id: z.string().min(1).max(64), label: z.string().max(100), endsAt: z.number().nullable(), remainingMs: z.number(), durationMs: z.number().min(0) };
/** Added in 0.2. One that cannot be read is left out; the slides matter more. */
const extra = {
  message: z.object({ id: z.string().min(1).max(64), text: z.string().min(1).max(300), position: z.enum(['top', 'bottom']), style: z.enum(['bar', 'ticker']), until: z.number().nullable() }).nullable().catch(null),
  countdown: z.object({ ...timer, mode: z.enum(['full', 'corner']), doneText: z.string().max(200), look: themeSchema.pick({ background: true, title: true, caption: true, width: true, height: true }) }).nullable().catch(null),
  stageTimer: z.object({ ...timer, warnMs: z.number().min(0) }).nullable().catch(null),
};
const envelope = z.object({ playlist: z.unknown(), index: z.number().int().min(0), screen: z.enum(['slides', 'black', 'logo', 'clear']), savedAt: z.string(), ...extra });

/** Remembers a running session on disk so a crash or power cut can be recovered from. */
export class LiveSessionStore {
  private timer: NodeJS.Timeout | null = null;
  private pending: SavedSession | null = null;
  constructor(private readonly file: string, private readonly debounceMs = 250, private readonly onError: (e: unknown) => void = () => undefined) {}

  record(s: LiveState): void {
    if (!s.live || !s.playlist) { this.clear(); return; }
    this.pending = { playlist: s.playlist, index: s.index, screen: s.screen, message: s.message, countdown: s.countdown, stageTimer: s.stageTimer, savedAt: new Date().toISOString() };
    this.timer ??= setTimeout(() => this.flush(), this.debounceMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending) return;
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.pending), { flush: true });
      renameSync(`${this.file}.tmp`, this.file);
    } catch (e) { this.onError(e); }
    this.pending = null;
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    rmSync(this.file, { force: true });
  }

  /** null when there is none or it cannot be trusted. */
  load(): SavedSession | null {
    try {
      const saved = envelope.parse(JSON.parse(readFileSync(this.file, 'utf8')));
      const go = liveCommandSchema.parse({ type: 'goLive', playlist: saved.playlist, index: saved.index });
      return go.type === 'goLive' ? { ...saved, playlist: go.playlist } : null;
    } catch { return null; }
  }
}
