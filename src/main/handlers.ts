/** The implementation of every contract channel. Electron is reached only through the injected `Shell`. */
import { open, readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { Channel } from '../shared/channels';
import { contract, type Args, type EventPayloads, type ImportSummary, type Result } from '../shared/contract';
import { t, tn } from '../shared/i18n';
import type { AppCore } from './app-core';
import { toUserMessage, UserError } from './core/errors';
import { decodeText } from './core/text';
import { mediaIdsIn, type ArchiveType } from './modules/archive';
import { parseBible } from './modules/bible-formats';
import type { DisplayManager } from './modules/display';
import { isShowing } from './modules/live';
import { isSqlite, songsFromOpenLp } from './modules/openlp';
import { songFromOpenLyrics, songFromText } from './modules/song-formats';


export interface FileFilter { name: string; extensions: string[] }
export interface Shell {
  version: string;
  openFiles(o: { title: string; filters: FileFilter[]; multiple?: boolean }): Promise<string[] | null>;
  openFolder(o: { title: string }): Promise<string | null>;
  saveFile(o: { title: string; defaultName: string; filters: FileFilter[] }): Promise<string | null>;
  openUserGuide(): void;
  toggleFullscreen(): void;
  zoom(direction: 'in' | 'out' | 'reset'): void;
  minimize(): void;
  quit(): void;
  identifyDisplays(): void;
}

export type Handlers = { [C in Channel]: (...args: Args<C>) => Result<C> | Promise<Result<C>> };
type Area = EventPayloads['data.changed']['areas'][number];

const chancelFile = (): FileFilter => ({ name: t('Graceland file'), extensions: ['graceland', 'chancel'] });
const backupFile = (): FileFilter => ({ name: t('Graceland backup'), extensions: ['graceland-backup', 'chancel-backup'] });
const mediaFilters = (): FileFilter[] => [
  { name: t('Pictures, video and sound'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'tif', 'tiff', 'mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi', 'wmv', 'mpg', 'mpeg', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'wma', 'aif', 'aiff'] },
  { name: t('All files'), extensions: ['*'] },
];

/** Areas whose lists a window must fetch again after each successful call. */
const CHANGES: Partial<Record<Channel, Area[]>> = {
  'settings.update': ['settings'],
  'songs.save': ['songs'], 'songs.remove': ['songs'], 'songs.setFavorite': ['songs'], 'songs.createPresentation': ['presentations'], 'songs.import': ['songs', 'themes', 'media'],
  'bible.resolve': ['bible'], 'bible.toPlaylist': ['bible'], 'bible.createPresentation': ['presentations', 'bible'], 'bible.setFavorite': ['bible'], 'bible.clearHistory': ['bible'], 'bible.importTranslation': ['bible'], 'bible.removeTranslation': ['bible'],
  'presentations.create': ['presentations'], 'presentations.save': ['presentations'], 'presentations.duplicate': ['presentations'], 'presentations.remove': ['presentations'], 'presentations.applyTheme': ['presentations'], 'documents.import': ['presentations', 'themes', 'media'],
  'themes.save': ['themes'], 'themes.duplicate': ['themes'], 'themes.remove': ['themes', 'settings'], 'themes.import': ['themes', 'media'],
  'media.import': ['media'], 'media.importPaths': ['media'], 'media.update': ['media'], 'media.remove': ['media'], 'media.saveCollection': ['media'], 'media.removeCollection': ['media'],
  'announcements.save': ['announcements'], 'announcements.remove': ['announcements'],
  'services.save': ['services'], 'services.duplicate': ['services'], 'services.remove': ['services'], 'services.import': ['services', 'songs', 'presentations', 'announcements', 'themes', 'media'],
  'backup.create': ['backup'], 'backup.validate': ['backup'], 'backup.remove': ['backup'], 'backup.restore': ['songs', 'bible', 'presentations', 'themes', 'media', 'announcements', 'services', 'settings', 'backup'],
  'backup.restoreFromFile': ['songs', 'bible', 'presentations', 'themes', 'media', 'announcements', 'services', 'settings', 'backup'],
};

async function headOf(path: string, bytes: number): Promise<Uint8Array> {
  const file = await open(path, 'r');
  try { return (await file.read(new Uint8Array(bytes), 0, bytes, 0)).buffer; } finally { await file.close(); }
}

const fileSafe = (name: string): string => name.replace(/[<>:"/\\|?*]+/g, ' ').replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 100) || 'Graceland';

export function createHandlers(core: AppCore, displays: DisplayManager, shell: Shell): Handlers {
  const { songs, bible, presentations, themes, media, announcements, services, settings, live, music, playlists, archive, backups, recents } = core;

  const exportTo = async (title: string, name: string, write: (path: string) => Promise<void>, filter = chancelFile()) => {
    const path = await shell.saveFile({ title, defaultName: `${fileSafe(name)}.${filter.extensions[0]}`, filters: [filter] });
    if (path) await write(path);
    return path ? { path } : null;
  };
  /** Several files at once: good ones are kept, bad ones become warnings. */
  const importFiles = async (o: Parameters<Shell['openFiles']>[0], read: (path: string) => Promise<ImportSummary>): Promise<ImportSummary | null> => {
    const files = await shell.openFiles(o);
    if (!files?.length) return null;
    const total: ImportSummary = { imported: 0, names: [], ids: [], warnings: [], notes: [] };
    for (const f of files) {
      try {
        const r = await read(f);
        total.imported += r.imported; total.names.push(...r.names); total.ids.push(...r.ids); total.warnings.push(...r.warnings); total.notes.push(...r.notes);
      } catch (e) {
        if (files.length === 1) throw e;
        if (!(e instanceof UserError)) core.log.error('Import failed', e);
        total.warnings.push(`${basename(f)}: ${toUserMessage(e)}`);
      }
    }
    if (!total.imported && total.warnings.length) throw new UserError(total.warnings.slice(0, 3).join(' '));
    return total;
  };
  const importArchive = (title: string, type: ArchiveType) => importFiles({ title, filters: [chancelFile()] }, (f) => archive.import(f, type));

  const importSongFile = async (path: string): Promise<ImportSummary> => {
    if (isSqlite(await headOf(path, 16))) {
      const found = songsFromOpenLp(path);
      const { added, existing, failed } = await songs.addAll(found.songs);
      const left = found.skipped + failed;
      return {
        imported: added.length, names: added.map((s) => s.title), ids: added.map((s) => s.id),
        warnings: [...(existing ? [tn(existing, '{n} already in the library, left as it is.', '{n} already in the library, left as they are.')] : []), ...(left ? [t('{n} without usable lyrics, left out.', { n: left })] : [])], notes: [],
      };
    }
    const data = await readFile(path);
    if (data.subarray(0, 2).toString('latin1') === 'PK') return archive.import(path, 'songs');
    if (data.length > 5_000_000) throw new UserError(t('This file is too large to be a song.'));
    const text = decodeText(data);
    const title = basename(path, extname(path));
    const song = songs.save(/^\s*(\uFEFF)?</.test(text) ? songFromOpenLyrics(text, title) : songFromText(text, title));
    return { imported: 1, names: [song.title], ids: [song.id], warnings: [], notes: [] };
  };

  const mustNotBeLive = () => { if (live.state.live) throw new UserError(t('A presentation is live. Stop the live output before restoring a backup.')); };
  const restore = async (file: string) => {
    mustNotBeLive();
    // Ends a message, a countdown and the music as well: they use files of the library that is being replaced.
    live.stop();
    music.stop();
    displays.close();
    await core.sharing.duringRestore(() => backups.restore(file));
  };

  return {
    'app.info': () => ({ version: shell.version, platform: process.platform, dataDir: core.paths.root, ffmpegAvailable: core.ffmpeg.available }),
    'app.recents': () => recents.list(),
    'app.openUserGuide': () => shell.openUserGuide(),
    'app.toggleFullscreen': () => shell.toggleFullscreen(),
    'app.zoom': (direction) => shell.zoom(direction),
    'app.quit': () => shell.quit(),
    'app.minimize': () => shell.minimize(),

    'settings.get': () => settings.get(),
    'settings.update': (patch) => {
      const saved = settings.update(patch);
      if ('logoMediaId' in patch) live.refresh();
      if (patch.language || patch.music || patch.network || patch.lowerThird || patch.churchName !== undefined) core.settingsChanged();
      return saved;
    },

    'songs.list': (filter) => songs.list(filter),
    'songs.names': (filter) => songs.names(filter),
    'songs.get': (id) => { const s = songs.get(id); recents.touch('song', id); return s; },
    'songs.save': (song) => { core.sharing.beforeSave('songs', song); return songs.save(song); },
    'songs.remove': (id) => songs.remove(id),
    'songs.setFavorite': (id, favorite) => songs.setFavorite(id, favorite),
    'songs.toPlaylist': (id, arrangementId) => playlists.song(id, arrangementId),
    'songs.createPresentation': (id, options) => playlists.createFromSong(id, options),
    'songs.import': () => importFiles({ title: t('Import songs'), multiple: true, filters: [{ name: t('Songs'), extensions: ['txt', 'xml', 'graceland', 'chancel', 'sqlite'] }] }, importSongFile),
    'songs.export': (ids) => exportTo(t('Export songs'), ids.length === 1 ? songs.get(ids[0]!).title : t('Songs'), (p) => archive.exportSongs(ids, p)),

    'bible.translations': () => bible.translations(),
    'bible.books': (id) => bible.books(id),
    'bible.chapter': (id, book, chapter) => bible.chapter(id, book, chapter),
    'bible.search': (id, query) => bible.search(id, query),
    'bible.resolve': (p) => bible.resolve(p, { second: settings.get().bible.secondTranslationId }),
    'bible.createPresentation': (p, o) => playlists.createFromPassage(p, o),
    'bible.toPlaylist': (p, o) => playlists.bible(p, o),
    'bible.saved': () => bible.saved(),
    'bible.setFavorite': (p, favorite) => bible.setFavorite(p, favorite),
    'bible.clearHistory': () => bible.clearHistory(),
    'bible.importTranslation': async () => {
      const files = await shell.openFiles({ title: t('Import a Bible translation'), filters: [{ name: t('Bible (Graceland JSON, OSIS, Zefania)'), extensions: ['json', 'xml', 'osis'] }] });
      return files?.[0] ? bible.importTranslation(await parseBible(await readFile(files[0]), basename(files[0], extname(files[0])))) : null;
    },
    'bible.removeTranslation': (id) => {
      bible.removeTranslation(id);
      const { bible: options } = settings.get();
      const [first, second] = [options.translationId, options.secondTranslationId].map((x) => (x === id ? null : x)) as [string | null, string | null];
      if (first !== options.translationId || second !== options.secondTranslationId) { settings.update({ bible: { ...options, translationId: first, secondTranslationId: second } }); core.emit('data.changed', { areas: ['settings'] }); }
    },

    'presentations.list': (filter) => presentations.list(filter),
    'presentations.get': (id) => { const p = presentations.get(id); recents.touch('presentation', id); return p; },
    'presentations.create': (input) => presentations.create(input),
    'presentations.save': (p) => { core.sharing.beforeSave('presentations', p); return presentations.save(p); },
    'presentations.duplicate': (id) => presentations.duplicate(id),
    'presentations.remove': (id) => presentations.remove(id),
    'presentations.applyTheme': (id, themeId) => presentations.applyTheme(id, themeId),
    'presentations.export': (id) => exportTo(t('Export presentation'), presentations.get(id).name, (p) => archive.exportPresentation(id, p)),
    'presentations.toPlaylist': (id) => playlists.presentation(id),

    'themes.list': () => themes.list(),
    'themes.save': (t) => { core.sharing.beforeSave('themes', t); return themes.save(t); },
    'themes.duplicate': (id) => themes.duplicate(id),
    'themes.remove': (id) => themes.remove(id),
    'themes.export': (id) => exportTo(t('Export theme'), themes.get(id).name, (p) => archive.exportTheme(id, p)),
    'themes.import': () => importArchive(t('Import a theme'), 'theme'),

    'media.list': (filter) => media.list(filter),
    'media.import': async () => {
      const files = await shell.openFiles({ title: t('Import media'), multiple: true, filters: mediaFilters() });
      return files?.length ? media.import(files.map((path) => ({ path }))) : null;
    },
    'media.importPaths': (paths) => media.import(paths.map((path) => ({ path }))),
    'media.update': (id, patch) => media.update(id, patch),
    'media.remove': (id) => {
      if (isShowing(live.state) && mediaIdsIn([live.state.playlist, live.state.countdown]).has(id)) throw new UserError(t('This file is part of what is live right now. Stop the live output before deleting it.'));
      if (music.uses(id)) throw new UserError(t('This file is in the background music right now. Stop the music before deleting it.'));
      const s = settings.get();
      const cleared = { ...(s.logoMediaId === id && { logoMediaId: null }), ...(s.defaultBackgroundMediaId === id && { defaultBackgroundMediaId: null }) };
      if (Object.keys(cleared).length) { settings.update(cleared); live.refresh(); }
      return media.remove(id);
    },
    'media.usage': (id) => media.usage(id),
    'media.collections': () => media.collections(),
    'media.saveCollection': (c) => media.saveCollection(c),
    'media.removeCollection': (id) => media.removeCollection(id),
    'media.toPlaylist': (id) => playlists.mediaAsset(id),

    'announcements.list': () => announcements.list(),
    'announcements.save': (a) => { core.sharing.beforeSave('announcements', a); return announcements.save(a); },
    'announcements.remove': (id) => announcements.remove(id),
    'announcements.toPlaylist': (id) => playlists.announcement(id),

    'services.list': () => services.list(),
    'services.get': (id) => { const s = services.get(id); recents.touch('service', id); return s; },
    'services.save': (s) => { core.sharing.beforeSave('services', s); return services.save(s); },
    'services.duplicate': (id, options) => services.duplicate(id, options),
    'services.remove': (id) => services.remove(id),
    'services.export': (id) => exportTo(t('Export service'), services.get(id).name, (p) => archive.exportService(id, p)),
    'services.import': () => importArchive(t('Import a service'), 'service'),
    'services.toPlaylist': (id) => playlists.service(id),

    'live.state': () => live.state,
    'live.command': (command) => {
      live.command(command);
      if (command.type === 'goLive') displays.open();
      return live.state;
    },
    'live.displays': () => displays.list(),
    'live.selectDisplay': (key) => displays.select(key),
    'live.openOutput': () => { displays.open(); return live.state; },
    'live.closeOutput': () => { displays.close(); return live.state; },
    'live.setFullscreen': (on) => { displays.setFullscreen(on); return live.state; },
    'live.identifyDisplays': () => shell.identifyDisplays(),
    'live.previousSession': () => {
      const s = core.previousSession();
      return s && { title: s.playlist.title, index: s.index, slideCount: s.playlist.slides.length, savedAt: s.savedAt };
    },
    'live.resumeSession': () => {
      const s = core.previousSession();
      if (!s) throw new UserError(t('There is no earlier session to resume.'));
      live.resume(s);
      displays.open();
      return live.state;
    },
    'live.discardSession': () => core.discardSession(),

    'overlay.showMessage': (m) => { live.showMessage(m); displays.open(); return live.state; },
    'overlay.clearMessage': () => { live.clearMessage(); return live.state; },

    'timers.start': ({ kind, themeId, ...o }) => {
      if (kind === 'stage') live.startStageTimer(o);
      else {
        const { background, title, caption, width, height } = themes.forUse(themeId, 'song');
        live.startCountdown({ ...o, look: { background, title, caption, width, height } });
        displays.open();
      }
      return live.state;
    },
    'timers.pause': (kind) => { live.pauseTimerOf(kind); return live.state; },
    'timers.resume': (kind) => { live.resumeTimerOf(kind); return live.state; },
    'timers.add': (kind, sec) => { live.addTime(kind, sec); return live.state; },
    'timers.stop': (kind) => { live.stopTimerOf(kind); return live.state; },

    'music.state': () => music.state,
    'music.play': ({ mediaIds, index }) => core.playMusic(mediaIds, index),
    'music.toggle': () => { music.toggle(); return music.state; },
    'music.next': () => { music.next(); return music.state; },
    'music.previous': () => { music.previous(); return music.state; },
    'music.seek': (sec) => { music.seek(sec); return music.state; },
    'music.setVolume': (volume) => { music.setVolume(volume); return music.state; },
    'music.setRepeat': (repeat) => { music.setRepeat(repeat); return music.state; },
    'music.fadeOut': () => { music.fadeOut(); return music.state; },
    'music.stop': () => { music.stop(); return music.state; },

    'documents.open': async () => {
      const files = await shell.openFiles({ title: t('Import a presentation'), filters: [{ name: t('Presentations'), extensions: ['graceland', 'chancel', 'pdf', 'pptx'] }] });
      return files?.[0] ? core.documents.open(files[0]) : null;
    },
    'documents.import': (o) => core.documents.import(o),
    'documents.cancel': (ticket) => core.documents.cancel(ticket),

    'network.status': () => core.network.status(),
    'network.newCode': () => core.network.newCode(),
    'network.pageLink': (role) => core.network.pageLink(role),
    'network.removeDevice': (id) => core.network.removeDevice(id),
    'network.removeAllDevices': () => core.network.removeAllDevices(),

    'sharing.status': () => core.sharing.status(),
    'sharing.choose': async () => {
      const folder = await shell.openFolder({ title: t('Choose the folder for the shared library') });
      return folder ? core.sharing.inspect(folder) : null;
    },
    'sharing.join': () => core.sharing.join(),
    'sharing.leave': () => core.sharing.leave(),
    'sharing.syncNow': () => core.sharing.syncNow(),
    'sharing.setComputerName': (name) => core.sharing.setComputerName(name),
    'sharing.answerDeletions': (choice) => core.sharing.answerDeletions(choice),
    'sharing.dismissConflict': (id) => core.sharing.dismissConflict(id),

    'backup.list': () => backups.list(),
    'backup.create': (o) => backups.create(o),
    'backup.validate': (id) => backups.validate(id),
    'backup.restore': (id) => restore(backups.pathOf(id)),
    'backup.restoreFromFile': async () => {
      mustNotBeLive();
      const files = await shell.openFiles({ title: t('Restore from a backup file'), filters: [backupFile()] });
      if (!files?.[0]) return null;
      await restore(files[0]);
      return { restored: true };
    },
    'backup.remove': (id) => backups.remove(id),
    'backup.saveCopy': (id) => exportTo(t('Save a copy of the backup'), basename(backups.pathOf(id)).replace(/\.(graceland|chancel)-backup$/, ''), (p) => backups.saveCopy(id, p), backupFile()),
  };
}

export type Reply = { ok: true; data: unknown } | { ok: false; message: string };

/** Validates, runs, and announces what changed. Never throws. */
export async function dispatch(handlers: Handlers, core: Pick<AppCore, 'log' | 'emit'>, channel: Channel, args: unknown[]): Promise<Reply> {
  try {
    const parsed = contract[channel].args.parse(args);
    const data = await (handlers[channel] as (...a: unknown[]) => unknown)(...(parsed as unknown[]));
    const areas = CHANGES[channel];
    if (areas) core.emit('data.changed', { areas });
    return { ok: true, data };
  } catch (e) {
    if (!(e instanceof UserError)) core.log.error(channel, e);
    return { ok: false, message: toUserMessage(e) };
  }
}
