import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveCommandSchema } from '../../shared/contract';
import type { LiveScreen, LiveState, Playlist } from '../../shared/live';

export interface SavedSession { playlist: Playlist; index: number; screen: LiveScreen; savedAt: string }
const envelope = z.object({ playlist: z.unknown(), index: z.number().int().min(0), screen: z.enum(['slides', 'black', 'logo', 'clear']), savedAt: z.string() });

/** Remembers a running session on disk so a crash or power cut can be recovered from. */
export class LiveSessionStore {
  private timer: NodeJS.Timeout | null = null;
  private pending: SavedSession | null = null;
  constructor(private readonly file: string, private readonly debounceMs = 250, private readonly onError: (e: unknown) => void = () => undefined) {}

  record(s: LiveState): void {
    if (!s.live || !s.playlist) { this.clear(); return; }
    this.pending = { playlist: s.playlist, index: s.index, screen: s.screen, savedAt: new Date().toISOString() };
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
      return go.type === 'goLive' ? { playlist: go.playlist, index: go.index, screen: saved.screen, savedAt: saved.savedAt } : null;
    } catch { return null; }
  }
}
