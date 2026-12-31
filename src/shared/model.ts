/**
 * Domain model. Zod schemas are the single source of truth: types are inferred from them,
 * and the main process validates every IPC payload and imported file with the same schemas.
 */
import { z } from './zod';
import { DEFAULT_PORT, lowerThirdSchema } from './network';

export const uid = (): string => globalThis.crypto.randomUUID();

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1, 'A name is required').max(200);
const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'Use a #RRGGBB or #RRGGBBAA colour');
const iso = z.string().max(40);

/* ---------- Slides ---------- */

/** All element coordinates are in stage pixels (default 1920x1080), never screen pixels. */
export const DEFAULT_STAGE = { width: 1920, height: 1080 } as const;

export const backgroundSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('solid'), color }),
  z.object({ type: z.literal('gradient'), angle: z.number().min(0).max(360), stops: z.array(z.object({ color, at: z.number().min(0).max(100) })).min(2).max(6) }),
  z.object({ type: z.literal('image'), mediaId: id, fit: z.enum(['cover', 'contain', 'fill']), dim: z.number().min(0).max(1) }),
  z.object({ type: z.literal('video'), mediaId: id, fit: z.enum(['cover', 'contain', 'fill']), dim: z.number().min(0).max(1), loop: z.boolean() }),
]);
export type Background = z.infer<typeof backgroundSchema>;

export const textStyleSchema = z.object({
  fontFamily: z.string().min(1).max(100),
  fontSize: z.number().min(8).max(400),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  uppercase: z.boolean(),
  color,
  align: z.enum(['left', 'center', 'right', 'justify']),
  vAlign: z.enum(['top', 'middle', 'bottom']),
  lineHeight: z.number().min(0.7).max(3),
  letterSpacing: z.number().min(-20).max(100),
  shadow: z.object({ enabled: z.boolean(), x: z.number().min(-100).max(100), y: z.number().min(-100).max(100), blur: z.number().min(0).max(100), color }),
  outline: z.object({ enabled: z.boolean(), width: z.number().min(0).max(40), color }),
});
export type TextStyle = z.infer<typeof textStyleSchema>;

export const elementRoles = ['body', 'title', 'lyrics', 'scripture', 'translation', 'reference', 'announcement', 'label', 'logo', 'content'] as const;
export type ElementRole = (typeof elementRoles)[number];

const box = {
  x: z.number().min(-8000).max(8000),
  y: z.number().min(-8000).max(8000),
  width: z.number().min(1).max(16000),
  height: z.number().min(1).max(16000),
};
export const boxSchema = z.object(box);
export type Box = z.infer<typeof boxSchema>;

const elementBase = { id, ...box, rotation: z.number().min(-360).max(360), opacity: z.number().min(0).max(1), role: z.enum(elementRoles) };

export const elementSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), ...elementBase, text: z.string().max(20000), style: textStyleSchema }),
  z.object({ type: z.literal('image'), ...elementBase, mediaId: id, fit: z.enum(['cover', 'contain', 'fill']), radius: z.number().min(0).max(1000) }),
  z.object({ type: z.literal('video'), ...elementBase, mediaId: id, fit: z.enum(['cover', 'contain', 'fill']), loop: z.boolean(), muted: z.boolean() }),
  z.object({ type: z.literal('shape'), ...elementBase, shape: z.enum(['rect', 'ellipse', 'line']), fill: color, stroke: color, strokeWidth: z.number().min(0).max(100), radius: z.number().min(0).max(1000) }),
]);
export type SlideElement = z.infer<typeof elementSchema>;
export type TextElement = Extract<SlideElement, { type: 'text' }>;

export const transitionSchema = z.object({ type: z.enum(['cut', 'fade', 'crossfade', 'slide']), durationMs: z.number().int().min(0).max(5000) });
export type Transition = z.infer<typeof transitionSchema>;

export const slideSchema = z.object({
  id,
  label: z.string().max(200),
  background: backgroundSchema,
  elements: z.array(elementSchema).max(200),
  transition: transitionSchema,
  /** Seconds before moving on automatically; null waits for the operator. */
  autoAdvanceSec: z.number().min(1).max(3600).nullable(),
  /** Operator-only. Never sent to the audience window. */
  notes: z.string().max(20000),
});
export type Slide = z.infer<typeof slideSchema>;

export const presentationKinds = ['general', 'sermon', 'song', 'bible', 'announcement'] as const;
export const presentationSchema = z.object({
  id,
  name,
  kind: z.enum(presentationKinds),
  themeId: id.nullable(),
  /** The song this was generated from, when kind is 'song'. */
  songId: id.nullable(),
  width: z.number().int().min(320).max(7680),
  height: z.number().int().min(240).max(4320),
  slides: z.array(slideSchema).max(2000),
  createdAt: iso,
  updatedAt: iso,
});
export type Presentation = z.infer<typeof presentationSchema>;
/** What a list of songs shows. Leaves out the lyrics, which a large library cannot afford to copy for every key typed. */
export type SongName = Pick<Song, 'id' | 'title' | 'author' | 'category' | 'favorite'> & { arrangements: Pick<Song['arrangements'][number], 'id' | 'name'>[] };
export type PresentationSummary = Omit<Presentation, 'slides'> & { slideCount: number; firstSlide: Slide | null };

/* ---------- Themes ---------- */

export const themeCategories = ['worship', 'bible', 'sermon', 'announcement', 'event', 'christmas', 'easter', 'youth', 'prayer', 'custom'] as const;
export const themeSchema = z.object({
  id,
  name,
  category: z.enum(themeCategories),
  /** Built-in themes are read-only: duplicate to change. */
  builtIn: z.boolean(),
  width: z.number().int().min(320).max(7680),
  height: z.number().int().min(240).max(4320),
  background: backgroundSchema,
  title: z.object({ box: boxSchema, style: textStyleSchema }),
  body: z.object({ box: boxSchema, style: textStyleSchema }),
  /** Small text: scripture reference, section label, copyright line. */
  caption: z.object({ box: boxSchema, style: textStyleSchema }),
  transition: transitionSchema,
  updatedAt: iso,
});
export type Theme = z.infer<typeof themeSchema>;

/* ---------- Songs ---------- */

export const sectionKinds = ['verse', 'pre-chorus', 'chorus', 'bridge', 'outro', 'custom'] as const;
export const songSectionSchema = z.object({ id, kind: z.enum(sectionKinds), label: z.string().trim().min(1).max(80), text: z.string().max(20000), /** The same words in a second language, line for line. Empty = none. */ translation: z.string().max(20000).default('') });
export type SongSection = z.infer<typeof songSectionSchema>;

export const lyricOptionsSchema = z.object({
  linesPerSlide: z.number().int().min(1).max(12),
  /** null = use the theme's value. */
  fontSize: z.number().min(8).max(400).nullable(),
  align: z.enum(['left', 'center', 'right']).nullable(),
  vAlign: z.enum(['top', 'middle', 'bottom']).nullable(),
  background: backgroundSchema.nullable(),
  showLabels: z.boolean(),
  showCopyright: z.boolean(),
  /** Shows the second language under the first, for sections that have one. */
  showTranslation: z.boolean().default(true),
});
export type LyricOptions = z.infer<typeof lyricOptionsSchema>;

export const songSchema = z.object({
  id,
  title: name,
  author: z.string().max(300),
  copyright: z.string().max(500),
  ccli: z.string().max(40),
  key: z.string().max(12),
  tempo: z.number().int().min(20).max(300).nullable(),
  category: z.string().max(80),
  favorite: z.boolean(),
  themeId: id.nullable(),
  sections: z.array(songSectionSchema).max(100),
  /** Section ids in sung order; a section may repeat. Empty list = every section once, in order. */
  arrangements: z.array(z.object({ id, name, sectionIds: z.array(id).max(300) })).max(30),
  createdAt: iso,
  updatedAt: iso,
});
export type Song = z.infer<typeof songSchema>;

/* ---------- Bible ---------- */

export interface BibleTranslation { id: string; code: string; name: string; language: string; copyright: string; bundled: boolean; verseCount: number }
export interface BibleBook { number: number; name: string; chapterCount: number }
export interface BibleVerse { chapter: number; verse: number; text: string }
export const passageSchema = z.object({
  translationId: id,
  book: z.number().int().min(1).max(200),
  chapter: z.number().int().min(1).max(200),
  /** Selected verse numbers, ascending; may have gaps. When `to` is set: exactly one number, the first verse. */
  verses: z.array(z.number().int().min(1).max(300)).min(1).max(200),
  /** Last verse of a reading that runs into a later chapter of the same book. */
  to: z.object({ chapter: z.number().int().min(1).max(200), verse: z.number().int().min(1).max(300) }).nullable().default(null),
});
/** Readings longer than this are refused, so a slip like "Ps 1:1-150:6" cannot make thousands of slides. */
export const MAX_PASSAGE_VERSES = 200;
export type Passage = z.infer<typeof passageSchema>;
export interface ResolvedPassage extends Passage { bookName: string; translationCode: string; copyright: string; reference: string; content: BibleVerse[]; /** The same verses in a second translation. A verse it lacks is absent. */ second: { translationCode: string; copyright: string; content: BibleVerse[] } | null }
export interface SavedPassage { id: string; passage: Passage; reference: string; translationCode: string; favorite: boolean; usedAt: string }
export interface BibleSearchHit { book: number; bookName: string; chapter: number; verse: number; text: string }

export const bibleOptionsSchema = z.object({
  versesPerSlide: z.number().int().min(1).max(10),
  /** Start a new slide rather than exceed this many characters. */
  maxChars: z.number().int().min(60).max(1200),
  showVerseNumbers: z.boolean(),
  showReference: z.boolean(),
  secondTranslationId: id.nullable().default(null),
});
export type BibleOptions = z.infer<typeof bibleOptionsSchema>;

/* ---------- Media ---------- */

export const mediaCategories = ['general', 'background', 'loop', 'logo', 'presentation'] as const;
export interface MediaAsset {
  id: string; name: string; type: 'image' | 'video' | 'audio'; category: (typeof mediaCategories)[number];
  originalName: string; mime: string; size: number; width: number | null; height: number | null; durationSec: number | null;
  favorite: boolean; collectionIds: string[]; hasThumbnail: boolean;
  /** True when the managed file is a converted copy, because the original could not be played directly. */
  converted: boolean;
  /** False when the managed file has gone missing from disk. */
  available: boolean;
  createdAt: string;
}
export interface MediaCollection { id: string; name: string; count: number }
export interface MediaImportResult { imported: MediaAsset[]; failed: { file: string; reason: string }[] }
export const mediaPatchSchema = z.object({ name, category: z.enum(mediaCategories), favorite: z.boolean(), collectionIds: z.array(id).max(100) }).partial();
export type MediaPatch = z.infer<typeof mediaPatchSchema>;

/* ---------- Announcements ---------- */

export const announcementCategories = ['event', 'activity', 'special-service', 'prayer-meeting', 'youth', 'conference', 'community'] as const;
export const announcementSchema = z.object({
  id,
  title: name,
  body: z.string().max(5000),
  category: z.enum(announcementCategories),
  imageMediaId: id.nullable(),
  themeId: id.nullable(),
  displaySec: z.number().int().min(1).max(3600),
  startsAt: iso.nullable(),
  expiresAt: iso.nullable(),
  isTemplate: z.boolean(),
  createdAt: iso,
  updatedAt: iso,
});
export type Announcement = z.infer<typeof announcementSchema>;

/* ---------- Services ---------- */

export const segmentKinds = ['opening', 'welcome', 'opening-prayer', 'worship', 'scripture', 'announcements', 'sermon', 'closing-prayer', 'benediction', 'custom'] as const;
const itemBase = { id, title: name, segment: z.enum(segmentKinds), durationSec: z.number().int().min(0).max(86400), notes: z.string().max(20000),
  /** What the background music does when this item goes on air. null = carry on as it is. */
  music: z.discriminatedUnion('action', [z.object({ action: z.literal('play'), mediaIds: z.array(id).min(1).max(200) }), z.object({ action: z.literal('stop') })]).nullable().default(null),
};
export const serviceItemSchema = z.discriminatedUnion('type', [
  /** A moment with nothing prepared (prayer, welcome). Shows its title on screen, or stays blank. */
  z.object({ type: z.literal('segment'), ...itemBase, showTitle: z.boolean() }),
  z.object({ type: z.literal('song'), ...itemBase, songId: id, arrangementId: id.nullable() }),
  /** The second translation belongs to the item, so changing the setting never changes a planned service. */
  z.object({ type: z.literal('bible'), ...itemBase, passage: passageSchema, secondTranslationId: id.nullable().default(null) }),
  z.object({ type: z.literal('presentation'), ...itemBase, presentationId: id }),
  z.object({ type: z.literal('media'), ...itemBase, mediaId: id }),
  /** null = every announcement that is active on the day. */
  z.object({ type: z.literal('announcement'), ...itemBase, announcementId: id.nullable() }),
]);
export type ServiceItem = z.infer<typeof serviceItemSchema>;
export const serviceSchema = z.object({
  id, name, date: iso.nullable(), isTemplate: z.boolean(), notes: z.string().max(20000), items: z.array(serviceItemSchema).max(300), createdAt: iso, updatedAt: iso,
});
export type Service = z.infer<typeof serviceSchema>;

/* ---------- Settings ---------- */

export const shortcutActions = ['next', 'previous', 'goLive', 'black', 'clear', 'logo', 'restore', 'exitFullscreen'] as const;
export type ShortcutAction = (typeof shortcutActions)[number];

export const languages = ['en', 'mn'] as const;
export type Language = (typeof languages)[number];
export const repeatModes = ['off', 'all', 'one'] as const;

export const settingsSchema = z.object({
  language: z.enum(languages),
  music: z.object({ volume: z.number().min(0).max(1), fadeSec: z.number().min(0).max(20), repeat: z.enum(repeatModes), /** Lowers the music while a clip with sound is on air. */ duck: z.boolean() }),
  network: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535), /** Only programs on this computer, such as OBS, can connect. */ thisComputerOnly: z.boolean() }),
  lowerThird: lowerThirdSchema,
  /** Ready-made texts for messages shown over a live slide. */
  messagePresets: z.array(z.string().trim().min(1).max(300)).max(50),
  churchName: z.string().max(200),
  logoMediaId: id.nullable(),
  defaultBackgroundMediaId: id.nullable(),
  defaultThemes: z.object({ song: id, bible: id, general: id, announcement: id }),
  /** Display label+size key, not the volatile OS id. See docs/DISPLAY_MANAGEMENT.md. */
  audienceDisplayKey: z.string().max(300).nullable(),
  /** One or more accelerators per action, e.g. ["ArrowRight", "Ctrl+Enter"]. */
  shortcuts: z.record(z.enum(shortcutActions), z.array(z.string().min(1).max(40)).max(6)),
  /** Repeated next/previous commands closer together than this are ignored. */
  doubleTriggerGuardMs: z.number().int().min(0).max(1000),
  /** When on, a single click on a slide sends it live while the output is live. */
  clickToLive: z.boolean(),
  lyrics: lyricOptionsSchema,
  bible: bibleOptionsSchema.extend({ translationId: id.nullable() }),
});
export type Settings = z.infer<typeof settingsSchema>;

export interface RecentFile { type: 'presentation' | 'song' | 'service'; id: string; name: string; openedAt: string }
export interface BackupRecord { id: string; fileName: string; createdAt: string; size: number; includesMedia: boolean; valid: boolean | null; reason: 'manual' | 'before-restore' }

/* ---------- Defaults ---------- */

export const FONT_FAMILIES = ['Montserrat', 'Noto Sans', 'Oswald', 'IBM Plex Sans', 'Lora', 'Source Serif 4'] as const;

export const baseTextStyle: TextStyle = {
  fontFamily: 'Montserrat', fontSize: 84, bold: true, italic: false, underline: false, uppercase: false, color: '#FFFFFF',
  align: 'center', vAlign: 'middle', lineHeight: 1.25, letterSpacing: 0,
  shadow: { enabled: true, x: 0, y: 4, blur: 18, color: '#000000A6' },
  outline: { enabled: false, width: 3, color: '#000000' },
};
export const defaultTransition: Transition = { type: 'crossfade', durationMs: 350 };

export const defaultShortcuts: Settings['shortcuts'] = {
  next: ['ArrowRight', 'PageDown', 'Space'],
  previous: ['ArrowLeft', 'PageUp'],
  goLive: ['Enter', 'F5'],
  black: ['B', 'Period'],
  clear: ['C'],
  logo: ['L'],
  restore: ['R'],
  exitFullscreen: ['Escape'],
};
export const defaultSettings: Settings = {
  language: 'en', music: { volume: 0.6, fadeSec: 3, repeat: 'all', duck: true }, messagePresets: [],
  network: { enabled: false, port: DEFAULT_PORT, thisComputerOnly: false },
  lowerThird: { fontFamily: 'Montserrat', fontSize: 52, align: 'center', background: 'bar', showTranslation: true, showReference: true },
  churchName: '', logoMediaId: null, defaultBackgroundMediaId: null,
  defaultThemes: { song: 'builtin-worship', bible: 'builtin-bible', general: 'builtin-sermon', announcement: 'builtin-announcement' },
  audienceDisplayKey: null, shortcuts: defaultShortcuts, doubleTriggerGuardMs: 250, clickToLive: false,
  lyrics: { linesPerSlide: 2, fontSize: null, align: null, vAlign: null, background: null, showLabels: false, showCopyright: true, showTranslation: true },
  bible: { versesPerSlide: 2, maxChars: 260, showVerseNumbers: true, showReference: true, secondTranslationId: null, translationId: null },
};

export function newSlide(theme?: Theme | null, label = ''): Slide {
  return { id: uid(), label, background: theme?.background ?? { type: 'solid', color: '#101418' }, elements: [], transition: theme?.transition ?? defaultTransition, autoAdvanceSec: null, notes: '' };
}
export function newTextElement(text: string, part: { box: Box; style: TextStyle }, role: ElementRole): TextElement {
  return { type: 'text', id: uid(), ...part.box, rotation: 0, opacity: 1, role, text, style: structuredClone(part.style) };
}
