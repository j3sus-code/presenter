/** Wires the modules together. Knows nothing about Electron, so it runs unchanged in tests. */
import { readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EventName } from '../shared/channels';
import type { EventPayloads } from '../shared/contract';
import { Database } from './core/database';
import { Logger } from './core/logger';
import { dataPaths } from './core/paths';
import { breathe } from './core/text';
import { Announcements } from './modules/announcements';
import { Archive } from './modules/archive';
import { Backups } from './modules/backup';
import { Bible } from './modules/bible';
import { parseBible } from './modules/bible-formats';
import { Ffmpeg } from './modules/ffmpeg';
import { LiveController } from './modules/live';
import { LiveSessionStore, type SavedSession } from './modules/live-session';
import { Media } from './modules/media';
import { Playlists } from './modules/playlists';
import { Presentations } from './modules/presentations';
import { Recents } from './modules/recents';
import { seedLibrary } from './modules/seed';
import { Services } from './modules/services';
import { SettingsStore } from './modules/settings';
import { Songs } from './modules/songs';
import { Themes } from './modules/themes';

export type Emit = <E extends EventName>(event: E, payload: EventPayloads[E]) => void;
export interface CoreOptions { dataDir: string; ffmpegPath: string | null; emit?: Emit; onLibraryReplaced?: () => void }
export type AppCore = ReturnType<typeof createCore>;

export function createCore(o: CoreOptions) {
  const emit: Emit = o.emit ?? (() => undefined);
  const paths = dataPaths(o.dataDir);
  const log = new Logger(paths.log);
  // Leftovers of an import or backup that was cut short.
  for (const name of readdirSync(paths.temp)) rmSync(join(paths.temp, name), { recursive: true, force: true });

  const db = new Database(paths.db);
  db.open();
  const settings = new SettingsStore(db);
  const ffmpeg = new Ffmpeg(o.ffmpegPath);
  const media = new Media(db, paths, ffmpeg, settings, (p) => emit('media.importProgress', p));
  const themes = new Themes(db, settings, (id) => media.typeOf(id));
  const songs = new Songs(db);
  const bible = new Bible(db);
  const presentations = new Presentations(db, themes);
  const announcements = new Announcements(db);
  const services = new Services(db);
  const recents = new Recents(db);
  const playlists = new Playlists({ songs, bible, presentations, themes, media, announcements, services, settings });
  const archive = new Archive({ db, paths, songs, presentations, themes, services, announcements, bible, media });
  const backups = new Backups(db, paths, () => {
    settings.reload();
    themes.installBuiltIns();
    live.refresh();
    o.onLibraryReplaced?.();
  });
  themes.installBuiltIns();
  if (db.created) seedLibrary(songs, services);

  const live = new LiveController({
    now: () => performance.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    guardMs: () => settings.get().doubleTriggerGuardMs, logoMediaId: () => settings.get().logoMediaId,
  });
  const sessions = new LiveSessionStore(paths.session, 250, (e) => log.error('Saving the live session failed', e));
  let previous: SavedSession | null = sessions.load();
  let wasLive = false;
  live.onChange((s) => {
    // Only a real stop deletes the file: before that it may belong to a session that crashed.
    if (s.live || wasLive) sessions.record(s);
    if (s.live) previous = null;
    wasLive = s.live;
    emit('live.state', s);
  });

  let closing = false;
  return {
    paths, log, db, settings, ffmpeg, media, themes, songs, bible, presentations, announcements, services, recents, playlists, archive, backups, live, emit,
    previousSession: () => (live.state.live ? null : previous),
    discardSession: () => { previous = null; sessions.clear(); },

    /** Runs after the window is up. Safe to interrupt: the next start carries on. */
    async installBundledBibles(dir: string): Promise<void> {
      for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse()) {
        const id = `bible-${file.replace('.json', '')}`;
        if (closing || !bible.needsBundled(id)) continue;
        await breathe();
        const data = await parseBible(await readFile(join(dir, file)), id);
        await breathe();
        await bible.importTranslation(data, { id, bundled: true, cancelled: () => closing });
        emit('data.changed', { areas: ['bible'] });
      }
    },

    shutdown(): void {
      if (closing) return;
      closing = true;
      live.stop();
      ffmpeg.killAll();
      db.close();
    },
    flushSession: () => sessions.flush(),
  };
}
