/** Wires the modules together. Knows nothing about Electron, so it runs unchanged in tests. */
import { readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EventName } from '../shared/channels';
import type { EventPayloads } from '../shared/contract';
import { setLanguage, t } from '../shared/i18n';
import type { MusicState } from '../shared/live';
import type { Language } from '../shared/model';
import { sharedAreas } from '../shared/sharing';
import { Database } from './core/database';
import { Logger } from './core/logger';
import { dataPaths } from './core/paths';
import { toUserMessage, UserError } from './core/errors';
import { breathe } from './core/text';
import { Announcements } from './modules/announcements';
import { Archive } from './modules/archive';
import { Backups } from './modules/backup';
import { Bible } from './modules/bible';
import { parseBible } from './modules/bible-formats';
import { Ffmpeg } from './modules/ffmpeg';
import { clipIsHeard, LiveController } from './modules/live';
import { LiveSessionStore, type SavedSession } from './modules/live-session';
import { Media } from './modules/media';
import { Documents } from './modules/documents';
import type { OfficeInstall } from './modules/office';
import { PdfStalled, type PdfHost } from './modules/pdf';
import { Network } from './modules/network/server';
import type { StaticFile } from './modules/network/requests';
import { Sharing } from './modules/sharing/sharing';
import { MusicController, SILENT_HOST, type PlayerEvents, type PlayerHost } from './modules/music';
import { Playlists } from './modules/playlists';
import { Presentations } from './modules/presentations';
import { Recents } from './modules/recents';
import { seedLibrary } from './modules/seed';
import { Services } from './modules/services';
import { SettingsStore } from './modules/settings';
import { Songs } from './modules/songs';
import { Themes } from './modules/themes';

export type Emit = <E extends EventName>(event: E, payload: EventPayloads[E]) => void;
export interface CoreOptions {
  dataDir: string; ffmpegPath: string | null; emit?: Emit; onLibraryReplaced?: () => void;
  /** Of the system, e.g. "mn-MN". Decides the language until the operator chooses one. */
  locale?: string;
  /** Makes the background music heard. Without one it plays in silence. */
  player?: (events: PlayerEvents) => PlayerHost;
  /** Draws PDF pages. Without one no PDF can be opened. */
  pdf?: PdfHost;
  /** The pages for phones and OBS, by path. */
  networkFiles?: () => Map<string, StaticFile>;
  /** Finds PowerPoint or LibreOffice; replaced in tests. */
  office?: () => OfficeInstall | null;
  version?: string; hostName?: string;
  /** false: the shared library syncs only when asked, for tests. */
  automaticSync?: boolean;
}
export const languageOf = (locale: string): Language => (/^mn\b/i.test(locale) ? 'mn' : 'en');
const NO_PDF: PdfHost = { run: () => Promise.reject(new PdfStalled('no window')), close: () => undefined };
const SHARED_AREAS = new Set<string>(sharedAreas);
export type AppCore = ReturnType<typeof createCore>;

export function createCore(o: CoreOptions) {
  const emit: Emit = (event, payload) => {
    o.emit?.(event, payload);
    // Everything that changes a shared document says so here.
    if (event === 'data.changed' && (payload as EventPayloads['data.changed']).areas.some((a) => SHARED_AREAS.has(a))) sharing.nudge();
  };
  const paths = dataPaths(o.dataDir);
  const log = new Logger(paths.log);
  // Leftovers of an import or backup that was cut short.
  for (const name of readdirSync(paths.temp)) rmSync(join(paths.temp, name), { recursive: true, force: true });

  const db = new Database(paths.db);
  db.open();
  const settings = new SettingsStore(db, languageOf(o.locale ?? 'en'));
  setLanguage(settings.get().language);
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
    settingsChanged();
    themes.installBuiltIns();
    live.refresh();
    o.onLibraryReplaced?.();
  });
  themes.installBuiltIns();
  if (db.created) seedLibrary(songs, services);

  const timing = { now: () => performance.now(), setTimer: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimer: (h: unknown) => clearTimeout(h as NodeJS.Timeout) };
  const player: PlayerHost = o.player?.({ onReady: () => music.onReady(), onReport: (r) => music.onReport(r), onGone: () => { log.warn('Music player ended unexpectedly'); music.onGone(); } }) ?? SILENT_HOST;
  const music = new MusicController({
    host: player, ...timing, settings: () => settings.get().music,
    save: (patch) => { settings.update({ music: { ...settings.get().music, ...patch } }); emit('data.changed', { areas: ['settings'] }); },
  });
  music.onChange((s) => emit('music.state', s));
  /** `index` counts in `ids`; files that are gone or are not sound are passed over. */
  const playMusic = (ids: string[], index: number): MusicState => {
    const tracksIn = (list: string[]): MusicState['tracks'] => list.flatMap((id) => {
      const a = media.find(id);
      return a?.type === 'audio' ? [{ mediaId: id, name: a.name, durationSec: a.durationSec }] : [];
    });
    const tracks = tracksIn(ids);
    if (!tracks.length) throw new UserError(t('The background music is no longer in the media library.'));
    music.play(tracks, tracksIn(ids.slice(0, index)).length);
    return music.state;
  };
  const duck = () => music.setDucked(settings.get().music.duck && clipIsHeard(live.state));

  const live = new LiveController({
    ...timing, clock: () => Date.now(), onMusic: (m) => {
      if (m.action === 'stop') { music.fadeOut('stop'); return; }
      // Must never stand in the way of the slide change that caused it.
      try { playMusic(m.mediaIds, 0); } catch (e) { music.report(toUserMessage(e)); }
    },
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
    duck();
    emit('live.state', s);
  });

  const documents = new Documents({ archive, media, presentations, paths, pdf: o.pdf ?? NO_PDF, office: o.office, atomically: (work) => db.tx(work), unfinished: {
    read: () => { const row = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'import:unfinished'"); return row ? (JSON.parse(row.value) as string[]) : []; },
    write: (ids) => { if (ids.length) db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('import:unfinished', ?)", JSON.stringify(ids)); else db.run("DELETE FROM meta WHERE key = 'import:unfinished'"); },
  }, progress: (p) => emit('documents.progress', p) });
  documents.tidy();
  const network = new Network({
    live, settings: () => settings.get(), devicesFile: paths.devices, files: o.networkFiles ?? (() => new Map<string, StaticFile>()),
    onStatus: (s) => emit('network.status', s), onError: (e) => log.error('The web server failed', e),
  });
  const sharing = new Sharing({
    db, paths, log, backups, live, music, songs, presentations, services, announcements, themes, media, bible, version: o.version ?? '', hostName: o.hostName ?? 'Graceland', automatic: o.automaticSync,
    // Not through emit(): what came from the folder need not be sent back at once.
    onStatus: (s) => emit('sharing.status', s), onChanged: (areas) => o.emit?.('data.changed', { areas }),
  });

  const settingsChanged = () => {
    setLanguage(settings.get().language);
    music.settingsChanged();
    duck();
    network.apply();
  };

  let closing = false;
  return {
    paths, log, db, settings, ffmpeg, media, themes, songs, bible, presentations, announcements, services, recents, playlists, archive, backups, live, music, emit, documents, network, sharing, playMusic, settingsChanged,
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
      network.stop();
      sharing.close();
      documents.stop();
      live.stop();
      music.dispose();
      ffmpeg.killAll();
      db.close();
    },
    flushSession: () => sessions.flush(),
  };
}
