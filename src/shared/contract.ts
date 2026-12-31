/** Typed IPC contract: argument schemas (validated in main) and result types. */
import { z } from './zod';
import type { Channel, EventName } from './channels';
import type { DisplayInfo, LiveCommand, LiveState, MediaProgress, MusicState, Playlist } from './live';
import { networkRoles, type NetworkStatus, type PageLink } from './network';
import type { SharingOffer, SharingStatus } from './sharing';
import {
  announcementSchema, bibleOptionsSchema, lyricOptionsSchema, mediaPatchSchema, passageSchema, presentationKinds, presentationSchema, repeatModes, serviceItemSchema, serviceSchema, settingsSchema, slideSchema, songSchema, themeSchema,
  type Announcement, type BackupRecord, type BibleBook, type BibleSearchHit, type BibleTranslation, type BibleVerse, type MediaAsset, type MediaCollection, type MediaImportResult,
  type Presentation, type PresentationSummary, type RecentFile, type ResolvedPassage, type SavedPassage, type Service, type Settings, type Song, type SongName, type Theme,
} from './model';

const id = z.string().min(1).max(64);
const returns = <R>() => <A extends z.ZodTuple>(args: A) => ({ args }) as { args: A; __result?: R };
const none = z.tuple([]);

const playlistSchema: z.ZodType<Playlist> = z.object({
  source: z.object({ type: z.enum(['presentation', 'song', 'service', 'bible', 'announcement', 'media']), id: z.string().max(200) }),
  title: z.string().max(300), width: z.number().int().min(320).max(7680), height: z.number().int().min(240).max(4320),
  groups: z.array(z.object({
    id, title: z.string().max(300), kind: z.enum(['segment', 'song', 'bible', 'presentation', 'media', 'announcement']),
    segment: z.enum(['opening', 'welcome', 'opening-prayer', 'worship', 'scripture', 'announcements', 'sermon', 'closing-prayer', 'benediction', 'custom']).nullable(),
    notes: z.string().max(20000), start: z.number().int().min(0), count: z.number().int().min(1), music: serviceItemSchema.options[0].shape.music,
  })).min(1).max(500),
  slides: z.array(slideSchema).min(1).max(10000),
  warnings: z.array(z.string().max(500)).max(500),
});
const timerKind = z.enum(['audience', 'stage']);
const index = z.number().int().min(0).max(100000);
const screen = z.enum(['slides', 'black', 'logo', 'clear']);
export const liveCommandSchema: z.ZodType<LiveCommand> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('goLive'), playlist: playlistSchema, index }),
  z.object({ type: z.literal('next') }), z.object({ type: z.literal('previous') }),
  z.object({ type: z.literal('select'), index }),
  z.object({ type: z.literal('screen'), screen }),
  z.object({ type: z.literal('update'), playlist: playlistSchema }),
  z.object({ type: z.literal('transport'), patch: z.object({ playing: z.boolean(), muted: z.boolean(), volume: z.number().min(0).max(1), seekSec: z.number().min(0) }).partial() }),
  z.object({ type: z.literal('stop') }),
]);

export interface AppInfo { version: string; platform: string; dataDir: string; ffmpegAvailable: boolean }
/** Result of any action that opens a file dialog. null = the user cancelled. */
export type SavedFile = { path: string } | null;
export interface ImportSummary { imported: number; names: string[]; ids: string[]; /** What was lost or left out. */ warnings: string[]; /** What is good to know, though nothing was lost. */ notes: string[] }
/** A document picked for import. Nothing is imported until documents.import names its ticket. */
export interface OpenedDocument {
  ticket: string; fileName: string; type: 'Graceland' | 'pdf' | 'pptx';
  /** Pages or slides, when known without converting. */
  pages: number | null;
  /** For .pptx: the installed program that can show it exactly. null = only 'editable' is possible. */
  exactWith: 'powerpoint' | 'libreoffice' | null;
}
export interface BackupCheck { valid: boolean; problems: string[]; createdAt: string | null; counts: Record<string, number>; includesMedia: boolean }

const songFilter = z.object({ query: z.string().max(200), category: z.string().max(80), favorites: z.boolean() }).partial();
export const contract = {
  'app.info': returns<AppInfo>()(none),
  'app.recents': returns<RecentFile[]>()(none),
  'app.openUserGuide': returns<void>()(none),
  'app.toggleFullscreen': returns<void>()(none),
  'app.zoom': returns<void>()(z.tuple([z.enum(['in', 'out', 'reset'])])),
  'app.quit': returns<void>()(none),
  'app.minimize': returns<void>()(none),

  'settings.get': returns<Settings>()(none),
  'settings.update': returns<Settings>()(z.tuple([settingsSchema.partial()])),

  'songs.list': returns<Song[]>()(z.tuple([songFilter])),
  'songs.names': returns<SongName[]>()(z.tuple([songFilter])),
  'songs.get': returns<Song>()(z.tuple([id])),
  'songs.save': returns<Song>()(z.tuple([songSchema])),
  'songs.remove': returns<void>()(z.tuple([id])),
  'songs.setFavorite': returns<void>()(z.tuple([id, z.boolean()])),
  'songs.toPlaylist': returns<Playlist>()(z.tuple([id, id.nullable()])),
  /** options null = the saved lyric settings; sectionIds null = the whole song in arrangement order. */
  'songs.createPresentation': returns<Presentation>()(z.tuple([id, z.object({ arrangementId: id.nullable(), sectionIds: z.array(id).max(300).nullable(), themeId: id.nullable(), options: lyricOptionsSchema.nullable() })])),
  /** Plain text, OpenLyrics XML or .Graceland */
  'songs.import': returns<ImportSummary | null>()(none),
  'songs.export': returns<SavedFile>()(z.tuple([z.array(id).min(1).max(5000)])),

  'bible.translations': returns<BibleTranslation[]>()(none),
  'bible.books': returns<BibleBook[]>()(z.tuple([id])),
  'bible.chapter': returns<BibleVerse[]>()(z.tuple([id, z.number().int().min(1), z.number().int().min(1)])),
  'bible.search': returns<BibleSearchHit[]>()(z.tuple([id, z.string().max(200)])),
  /** Resolving also records the passage in history. */
  'bible.resolve': returns<ResolvedPassage>()(z.tuple([passageSchema])),
  'bible.createPresentation': returns<Presentation>()(z.tuple([passageSchema, z.object({ themeId: id.nullable(), options: bibleOptionsSchema.nullable() })])),
  'bible.toPlaylist': returns<Playlist>()(z.tuple([passageSchema, z.object({ themeId: id.nullable(), options: bibleOptionsSchema.nullable() })])),
  'bible.saved': returns<SavedPassage[]>()(none),
  'bible.setFavorite': returns<void>()(z.tuple([passageSchema, z.boolean()])),
  'bible.clearHistory': returns<void>()(none),
  /** Graceland JSON, OSIS XML or Zefania XML */
  'bible.importTranslation': returns<BibleTranslation | null>()(none),
  'bible.removeTranslation': returns<void>()(z.tuple([id])),

  'presentations.list': returns<PresentationSummary[]>()(z.tuple([z.object({ query: z.string().max(200), kind: z.enum(presentationKinds) }).partial()])),
  'presentations.get': returns<Presentation>()(z.tuple([id])),
  'presentations.create': returns<Presentation>()(z.tuple([z.object({ name: z.string().trim().min(1).max(200), kind: z.enum(presentationKinds), themeId: id.nullable() })])),
  'presentations.save': returns<Presentation>()(z.tuple([presentationSchema])),
  'presentations.duplicate': returns<Presentation>()(z.tuple([id])),
  'presentations.remove': returns<void>()(z.tuple([id])),
  'presentations.applyTheme': returns<Presentation>()(z.tuple([id, id])),
  'presentations.export': returns<SavedFile>()(z.tuple([id])),
  'presentations.toPlaylist': returns<Playlist>()(z.tuple([id])),

  'themes.list': returns<Theme[]>()(none),
  'themes.save': returns<Theme>()(z.tuple([themeSchema])),
  'themes.duplicate': returns<Theme>()(z.tuple([id])),
  'themes.remove': returns<void>()(z.tuple([id])),
  'themes.export': returns<SavedFile>()(z.tuple([id])),
  'themes.import': returns<ImportSummary | null>()(none),

  'media.list': returns<MediaAsset[]>()(z.tuple([z.object({ query: z.string().max(200), type: z.enum(['image', 'video', 'audio']), category: z.string().max(40), collectionId: id, favorites: z.boolean() }).partial()])),
  'media.import': returns<MediaImportResult | null>()(none),
  /** Paths come from the preload's webUtils.getPathForFile, for files the user dropped. */
  'media.importPaths': returns<MediaImportResult>()(z.tuple([z.array(z.string().min(1).max(4096)).min(1).max(200)])),
  'media.update': returns<MediaAsset>()(z.tuple([id, mediaPatchSchema])),
  'media.remove': returns<void>()(z.tuple([id])),
  /** Names of the documents that use this asset, to show before deleting it. */
  'media.usage': returns<string[]>()(z.tuple([id])),
  'media.collections': returns<MediaCollection[]>()(none),
  'media.saveCollection': returns<MediaCollection>()(z.tuple([z.object({ id: id.nullable(), name: z.string().trim().min(1).max(100) })])),
  'media.removeCollection': returns<void>()(z.tuple([id])),
  'media.toPlaylist': returns<Playlist>()(z.tuple([id])),

  'announcements.list': returns<Announcement[]>()(none),
  'announcements.save': returns<Announcement>()(z.tuple([announcementSchema])),
  'announcements.remove': returns<void>()(z.tuple([id])),
  /** null = every announcement active now, looping by displaySec */
  'announcements.toPlaylist': returns<Playlist>()(z.tuple([id.nullable()])),

  'services.list': returns<Service[]>()(none),
  'services.get': returns<Service>()(z.tuple([id])),
  'services.save': returns<Service>()(z.tuple([serviceSchema])),
  'services.duplicate': returns<Service>()(z.tuple([id, z.object({ asTemplate: z.boolean(), name: z.string().trim().min(1).max(200) })])),
  'services.remove': returns<void>()(z.tuple([id])),
  'services.export': returns<SavedFile>()(z.tuple([id])),
  'services.import': returns<ImportSummary | null>()(none),
  'services.toPlaylist': returns<Playlist>()(z.tuple([id])),

  'live.state': returns<LiveState>()(none),
  'live.command': returns<LiveState>()(z.tuple([liveCommandSchema])),
  'live.displays': returns<DisplayInfo[]>()(none),
  'live.selectDisplay': returns<DisplayInfo[]>()(z.tuple([z.string().min(1).max(300)])),
  /** Fullscreen on a secondary display; a movable window when there is only one display. */
  'live.openOutput': returns<LiveState>()(none),
  'live.closeOutput': returns<LiveState>()(none),
  'live.setFullscreen': returns<LiveState>()(z.tuple([z.boolean()])),
  'live.identifyDisplays': returns<void>()(none),
  /** A live session interrupted by a crash or power loss, if there is one. */
  'live.previousSession': returns<{ title: string; index: number; slideCount: number; savedAt: string } | null>()(none),
  'live.resumeSession': returns<LiveState>()(none),
  'live.discardSession': returns<void>()(none),

  /** Shows over the slide, also when nothing is live. Replaces the message already there. */
  'overlay.showMessage': returns<LiveState>()(z.tuple([z.object({ text: z.string().trim().min(1).max(300), position: z.enum(['top', 'bottom']), style: z.enum(['bar', 'ticker']), durationSec: z.number().int().min(1).max(3600).nullable() })])),
  'overlay.clearMessage': returns<LiveState>()(none),

  /** Give durationSec, or endsAt (ISO) to count to a time of day. mode, doneText and themeId are used by 'audience' only, warnSec by 'stage' only. 'audience' opens the audience window. */
  'timers.start': returns<LiveState>()(z.tuple([z.object({
    kind: timerKind, label: z.string().max(100), durationSec: z.number().int().min(1).max(86400).nullable(), endsAt: z.string().max(40).nullable(),
    mode: z.enum(['full', 'corner']).default('full'), doneText: z.string().max(200).default(''), themeId: id.nullable().default(null), warnSec: z.number().int().min(0).max(3600).default(60),
  })])),
  'timers.pause': returns<LiveState>()(z.tuple([timerKind])),
  'timers.resume': returns<LiveState>()(z.tuple([timerKind])),
  /** Negative takes time away. */
  'timers.add': returns<LiveState>()(z.tuple([timerKind, z.number().int().min(-86400).max(86400)])),
  'timers.stop': returns<LiveState>()(z.tuple([timerKind])),

  'music.state': returns<MusicState>()(none),
  /** Audio assets only. Replaces what is playing. */
  'music.play': returns<MusicState>()(z.tuple([z.object({ mediaIds: z.array(id).min(1).max(500), index })])),
  'music.toggle': returns<MusicState>()(none),
  'music.next': returns<MusicState>()(none),
  'music.previous': returns<MusicState>()(none),
  'music.seek': returns<MusicState>()(z.tuple([z.number().min(0)])),
  'music.setVolume': returns<MusicState>()(z.tuple([z.number().min(0).max(1)])),
  'music.setRepeat': returns<MusicState>()(z.tuple([z.enum(repeatModes)])),
  /** Fades over settings.music.fadeSec, then pauses. */
  'music.fadeOut': returns<MusicState>()(none),
  'music.stop': returns<MusicState>()(none),

  /** Opens the file dialog for .Graceland, .pdf and .pptx. */
  'documents.open': returns<OpenedDocument | null>()(none),
  /**
   * 'pictures': every page as a full-size picture, exactly as designed (PDF always; .pptx through the installed program).
   * 'editable': .pptx only; text, pictures, tables and simple charts as elements. steps: one slide per click of a build animation.
   * pages: "1-5, 8" or null for all. .Graceland files ignore the options.
   */
  'documents.import': returns<ImportSummary>()(z.tuple([z.object({ ticket: id, mode: z.enum(['pictures', 'editable']), pages: z.string().max(200).nullable(), steps: z.boolean() })])),
  'documents.cancel': returns<void>()(z.tuple([id])),

  /** The server follows settings.network; these show and manage it. */
  'network.status': returns<NetworkStatus>()(none),
  /** Phones already paired stay. */
  'network.newCode': returns<NetworkStatus>()(none),
  'network.pageLink': returns<PageLink>()(z.tuple([z.enum(networkRoles)])),
  'network.removeDevice': returns<NetworkStatus>()(z.tuple([id])),
  'network.removeAllDevices': returns<NetworkStatus>()(none),

  'sharing.status': returns<SharingStatus>()(none),
  /** Opens the folder dialog and only looks. */
  'sharing.choose': returns<SharingOffer | null>()(none),
  /** Joins (or starts) the folder last offered by sharing.choose. Makes a backup first. */
  'sharing.join': returns<SharingStatus>()(none),
  'sharing.leave': returns<SharingStatus>()(none),
  'sharing.syncNow': returns<SharingStatus>()(none),
  'sharing.setComputerName': returns<SharingStatus>()(z.tuple([z.string().trim().min(1).max(60)])),
  /** 'delete' accepts the listed deletions here (a backup is made first); 'keep' puts these documents back in the folder. */
  'sharing.answerDeletions': returns<SharingStatus>()(z.tuple([z.enum(['delete', 'keep'])])),
  'sharing.dismissConflict': returns<SharingStatus>()(z.tuple([id])),

  'backup.list': returns<BackupRecord[]>()(none),
  'backup.create': returns<BackupRecord>()(z.tuple([z.object({ includeMedia: z.boolean() })])),
  'backup.validate': returns<BackupCheck>()(z.tuple([id])),
  /** Always takes a 'before-restore' backup first, then reloads the operator window. */
  'backup.restore': returns<void>()(z.tuple([id])),
  'backup.restoreFromFile': returns<{ restored: boolean } | null>()(none),
  'backup.remove': returns<void>()(z.tuple([id])),
  'backup.saveCopy': returns<SavedFile>()(z.tuple([id])),
} satisfies Record<Channel, { args: z.ZodTuple; __result?: unknown }>;

export type Args<C extends Channel> = z.infer<(typeof contract)[C]['args']>;
export type Result<C extends Channel> = NonNullable<(typeof contract)[C]> extends { __result?: infer R } ? R : never;

type Group<C extends string> = C extends `${infer G}.${string}` ? G : never;
type Method<C extends string, G extends string> = C extends `${G}.${infer M}` ? M : never;
export type InvokeApi = { [G in Group<Channel>]: { [M in Method<Channel, G>]: `${G}.${M}` extends infer C extends Channel ? (...args: Args<C>) => Promise<Result<C>> : never } };

export interface EventPayloads {
  'live.state': LiveState;
  'live.displays': DisplayInfo[];
  'live.mediaProgress': MediaProgress;
  'music.state': MusicState;
  'documents.progress': { ticket: string; done: number; total: number };
  'network.status': NetworkStatus;
  'sharing.status': SharingStatus;
  /** Refetch the lists for these areas. */
  'data.changed': { areas: ('songs' | 'bible' | 'presentations' | 'themes' | 'media' | 'announcements' | 'services' | 'settings' | 'backup')[] };
  'media.importProgress': { file: string; done: number; total: number; stage: 'checking' | 'copying' | 'converting' };
}
export type GracelandApi = InvokeApi & {
  on<E extends EventName>(event: E, listener: (payload: EventPayloads[E]) => void): () => void;
  /** Import files dropped onto the window. */
  importDroppedFiles(files: File[]): Promise<MediaImportResult>;
};

export const mediaUrl = (mediaId: string): string => `media://asset/${encodeURIComponent(mediaId)}`;
export const thumbnailUrl = (mediaId: string): string => `media://thumb/${encodeURIComponent(mediaId)}`;
