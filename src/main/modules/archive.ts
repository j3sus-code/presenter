import { mkdir, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import type { ImportSummary } from '../../shared/contract';
import {
  announcementSchema, mediaCategories, passageSchema, presentationSchema, serviceSchema, songSchema, themeSchema, uid,
  type Announcement, type Presentation, type Service, type ServiceItem, type Song, type Theme,
} from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import type { DataPaths } from '../core/paths';
import { fold, nowIso, parseJson } from '../core/text';
import { writeZip, ZipReader, type ZipInput } from '../core/zip';
import type { Announcements } from './announcements';
import type { Bible } from './bible';
import type { Media } from './media';
import { withNewIds, type Presentations } from './presentations';
import type { Services } from './services';
import type { Songs } from './songs';
import type { Themes } from './themes';
import { t, tn } from '../../shared/i18n';

export type ArchiveType = 'presentation' | 'songs' | 'theme' | 'service';
function wrongPlace(type: ArchiveType): string {
  switch (type) {
    case 'presentation': return t('This file contains a presentation. Import it from Presentations.');
    case 'songs': return t('This file contains songs. Import it from Songs.');
    case 'theme': return t('This file contains a theme. Import it from Templates.');
    case 'service': return t('This file contains a service. Import it from the Service Planner.');
  }
}
const MAX_MANIFEST = 128 * 1024 * 1024;

const mediaEntrySchema = z.object({ id: z.string().min(1).max(64), entry: z.string().min(1).max(200), name: z.string().trim().min(1).max(200), originalName: z.string().max(260), category: z.enum(mediaCategories) });
const manifestSchema = z.object({
  format: z.union([z.literal('Graceland'), z.literal('Chancel')]), version: z.number().int().min(1), type: z.enum(['presentation', 'songs', 'theme', 'service']), exportedAt: z.string().max(40),
  presentations: z.array(presentationSchema).max(1000).default([]), songs: z.array(songSchema).max(10_000).default([]), themes: z.array(themeSchema).max(500).default([]),
  announcements: z.array(announcementSchema).max(1000).default([]), service: serviceSchema.nullable().default(null),
  translations: z.array(z.object({ id: z.string().max(64), code: z.string().max(20) })).max(200).default([]), media: z.array(mediaEntrySchema).max(5000).default([]),
});
type Manifest = z.infer<typeof manifestSchema>;
type Content = Pick<Manifest, 'presentations' | 'songs' | 'themes' | 'announcements' | 'service'>;

const MEDIA_KEYS = new Set(['mediaId', 'imageMediaId', 'mediaIds']);
/** Every media id mentioned anywhere in a document. */
export function mediaIdsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) mediaIdsIn(v, into);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) {
    const ids = MEDIA_KEYS.has(k) ? [v].flat().filter((x) => typeof x === 'string') : [];
    if (ids.length) for (const id of ids) into.add(id);
    else mediaIdsIn(v, into);
  }
  return into;
}

export interface ArchiveDeps { db: Database; paths: DataPaths; songs: Songs; presentations: Presentations; themes: Themes; services: Services; announcements: Announcements; bible: Bible; media: Media }

/** Reads and writes .Graceland files: a zip with manifest.json and the media it needs. */
export class Archive {
  constructor(private readonly d: ArchiveDeps) {}

  /* ---------- Export ---------- */

  exportPresentation(id: string, target: string): Promise<void> { return this.write('presentation', target, { presentations: [this.d.presentations.get(id)] }); }
  exportSongs(ids: string[], target: string): Promise<void> { return this.write('songs', target, { songs: ids.map((id) => this.d.songs.get(id)) }); }
  exportTheme(id: string, target: string): Promise<void> { return this.write('theme', target, { themes: [{ ...this.d.themes.get(id), builtIn: false }] }); }

  exportService(id: string, target: string): Promise<void> {
    const service = this.d.services.get(id);
    const pick = <T>(find: (i: ServiceItem) => T | null): T[] => service.items.map(find).filter((x): x is NonNullable<typeof x> => x !== null);
    const unique = <T extends { id: string }>(list: T[]): T[] => [...new Map(list.map((x) => [x.id, x])).values()];
    const everyAnnouncement = service.items.some((i) => i.type === 'announcement' && i.announcementId === null);
    return this.write('service', target, {
      service,
      songs: unique(pick((i) => (i.type === 'song' ? this.d.songs.find(i.songId) : null))),
      presentations: unique(pick((i) => (i.type === 'presentation' ? this.d.presentations.find(i.presentationId) : null))),
      announcements: unique([...pick((i) => (i.type === 'announcement' && i.announcementId ? this.d.announcements.find(i.announcementId) : null)), ...(everyAnnouncement ? this.d.announcements.active(new Date(), service.date) : [])]),
    });
  }

  private async write(type: ArchiveType, target: string, part: Partial<Content>): Promise<void> {
    const c: Content = { presentations: [], songs: [], themes: [], announcements: [], service: null, ...part };
    const have = new Set(c.themes.map((t) => t.id));
    for (const id of [...c.presentations, ...c.songs, ...c.announcements].map((x) => x.themeId)) {
      const theme = id && !have.has(id) ? this.d.themes.find(id) : null;
      if (theme && !theme.builtIn) { have.add(theme.id); c.themes.push(theme); }
    }
    const passages = (c.service?.items ?? []).flatMap((i) => (i.type === 'bible' ? [i.passage.translationId, i.secondTranslationId] : []));
    const translations = this.d.bible.translations().filter((t) => passages.includes(t.id)).map(({ id, code }) => ({ id, code }));
    const files: ZipInput[] = [];
    const media: Manifest['media'] = [];
    for (const id of mediaIdsIn(c)) {
      const asset = this.d.media.find(id);
      const file = this.d.media.originalFile(id);
      if (!asset?.available || !file) continue;
      const entry = `media/${media.length + 1}${extname(file.path)}`;
      media.push({ id, entry, name: asset.name, originalName: asset.originalName, category: asset.category });
      files.push({ name: entry, file: file.path });
    }
    const manifest: Manifest = { format: 'Graceland', version: 1, type, exportedAt: nowIso(), ...c, translations, media };
    await writeZip(target, [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) }, ...files]);
  }

  /* ---------- Import ---------- */

  async import(file: string, expected: ArchiveType): Promise<ImportSummary> {
    const zip = await ZipReader.open(file);
    const temp = join(this.d.paths.temp, `import-${uid()}`);
    try {
      if (zip.size('manifest.json') === null) throw new UserError(t('{file} is not a Graceland file.', { file: basename(file) }));
      const raw = parseJson((await zip.read('manifest.json', MAX_MANIFEST)).toString('utf8'), basename(file));
      const kind = z.object({ format: z.union([z.literal('Graceland'), z.literal('Chancel')]), version: z.number(), type: z.string() }).safeParse(raw);
      if (!kind.success) throw new UserError(t('{file} is not a Graceland file.', { file: basename(file) }));
      if (kind.data.version > 1) throw new UserError(t('This file was made by a newer version of Graceland. Install the latest version to import it.'));
      const parsed = manifestSchema.safeParse(raw);
      if (!parsed.success) throw new UserError(t('{file} is damaged: its contents do not follow the Graceland format.', { file: basename(file) }));
      const m = parsed.data;
      if (m.type !== expected) throw new UserError(wrongPlace(m.type));
      if (expected === 'service' && !m.service) throw new UserError(t('{file} is damaged: the service itself is missing.', { file: basename(file) }));
      await mkdir(temp, { recursive: true });
      const warnings: string[] = [];
      const mediaIds = await this.importMedia(zip, m, temp, warnings);
      return this.d.db.tx(() => this.store(m, mediaIds, warnings));
    } finally {
      zip.close();
      await rm(temp, { recursive: true, force: true });
    }
  }

  private async importMedia(zip: ZipReader, m: Manifest, temp: string, warnings: string[]): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    for (const [i, entry] of m.media.entries()) {
      const path = join(temp, String(i));
      try { await zip.extract(entry.entry, path); } catch (e) {
        if (!(e instanceof UserError)) throw e;
        warnings.push(t('“{name}” could not be read from the file.', { name: entry.name }));
        continue;
      }
      // The normal import checks the bytes again and reuses a file the library already has.
      const { imported, failed } = await this.d.media.import([{ path, name: entry.originalName || entry.name, category: entry.category }]);
      await rm(path, { force: true });
      if (imported[0]) ids.set(entry.id, imported[0].id);
      else warnings.push(t('“{name}” was left out: {reason}', { name: entry.name, reason: failed[0]?.reason ?? t('it could not be read.') }));
    }
    return ids;
  }

  private store(m: Manifest, media: Map<string, string>, warnings: string[]): ImportSummary {
    const lost = [...mediaIdsIn({ p: m.presentations, t: m.themes, a: m.announcements, s: m.service })].filter((id) => !media.has(id)).length;
    if (lost) warnings.push(tn(lost, 'One media file is missing from the import and was left out.', '{n} media files are missing from the import and were left out.'));
    const themes = new Map(m.themes.map((t) => [t.id, this.d.themes.save(remapMedia({ ...t, id: uid(), builtIn: false }, media)).id]));
    const themeId = (id: string | null) => (id === null ? null : (themes.get(id) ?? (this.d.themes.find(id) ? id : null)));
    const songs = new Map(m.songs.map((s) => [s.id, this.storeSong({ ...s, themeId: themeId(s.themeId) }, m.type === 'service')]));
    const presentations = new Map(m.presentations.map((p) => {
      const copy = withNewIds(remapMedia(p, media));
      return [p.id, this.d.presentations.save({ ...copy, themeId: themeId(p.themeId), songId: p.songId && (songs.get(p.songId)?.id ?? null) })] as const;
    }));
    const announcements = new Map(m.announcements.map((a) => [a.id, this.storeAnnouncement({ ...remapMedia(a, media), themeId: themeId(a.themeId) }, m.type === 'service').id]));

    if (m.type === 'service') {
      const service = this.d.services.save(this.remapService(m, media, songs, presentations, announcements, warnings));
      return summary([service], warnings);
    }
    if (m.type === 'songs') return summary([...songs.values()].map((s) => ({ id: s.id, name: s.title })), warnings);
    if (m.type === 'presentation') return summary([...presentations.values()], warnings);
    return summary([...themes.values()].map((id) => this.d.themes.get(id)), warnings);
  }

  /** A song already in the library, word for word, is reused so weekly service files do not pile up copies. */
  private storeSong(song: Song, reuse: boolean): Song {
    const words = (s: Song) => fold([s.title, s.author, ...s.sections.map((x) => `${x.label} ${x.text} ${x.translation}`)].join(' '));
    const labels = (s: Song) => JSON.stringify(s.arrangements.map((a) => a.sectionIds.map((id) => s.sections.findIndex((x) => x.id === id))));
    const same = reuse ? this.d.songs.list({ query: song.title }).find((s) => words(s) === words(song) && labels(s) === labels(song)) : undefined;
    return same ?? this.d.songs.save({ ...song, id: uid() });
  }

  /** Copies of an active announcement would all join the loop, so one that says and shows the same is reused. */
  private storeAnnouncement(a: Announcement, reuse: boolean): Announcement {
    const key = (x: Announcement) => JSON.stringify([x.title, x.body, x.startsAt, x.expiresAt, x.imageMediaId, x.isTemplate]);
    const same = reuse ? this.d.announcements.list().find((x) => key(x) === key(a)) : undefined;
    return same ?? this.d.announcements.save({ ...a, id: uid() });
  }

  private remapService(m: Manifest, media: Map<string, string>, songs: Map<string, Song>, presentations: Map<string, Presentation>, announcements: Map<string, string>, warnings: string[]): Service {
    const installed = this.d.bible.translations();
    const codes = new Map(m.translations.map((x) => [x.id, x.code.toLowerCase()]));
    const dangling = (i: ServiceItem) => { warnings.push(t('“{name}” refers to something that is not in the file.', { name: i.title })); return i; };
    const items = m.service!.items.map((original): ServiceItem => {
      const i = { ...original, id: uid(), music: remapMusic(original.music, media) };
      switch (i.type) {
        case 'song': {
          const song = songs.get(i.songId);
          if (!song) return dangling(i);
          // A reused song has its own arrangement ids, in the same order.
          const n = m.songs.find((s) => s.id === i.songId)!.arrangements.findIndex((a) => a.id === i.arrangementId);
          return { ...i, songId: song.id, arrangementId: song.arrangements[n]?.id ?? null };
        }
        case 'presentation': { const p = presentations.get(i.presentationId); return p ? { ...i, presentationId: p.id } : dangling(i); }
        case 'media': { const id = media.get(i.mediaId); return id ? { ...i, mediaId: id } : i; }
        case 'announcement': { if (!i.announcementId) return i; const id = announcements.get(i.announcementId); return id ? { ...i, announcementId: id } : dangling(i); }
        case 'bible': {
          const here = (id: string) => (installed.find((x) => x.id === id) ?? installed.find((x) => x.code.toLowerCase() === codes.get(id)))?.id ?? null;
          const missing = (id: string) => {
            const code = codes.get(id);
            warnings.push(code
              ? t('“{name}” uses a Bible translation ({code}) that is not installed here.', { name: i.title, code: code.toUpperCase() })
              : t('“{name}” uses a Bible translation that is not installed here.', { name: i.title }));
          };
          const first = here(i.passage.translationId);
          const second = i.secondTranslationId && here(i.secondTranslationId);
          if (!first) missing(i.passage.translationId);
          if (i.secondTranslationId && !second) missing(i.secondTranslationId);
          return { ...i, passage: passageSchema.parse({ ...i.passage, translationId: first ?? i.passage.translationId }), secondTranslationId: second };
        }
        case 'segment': return i;
      }
    });
    return { ...m.service!, id: uid(), items };
  }
}

const summary = (list: { id: string; name: string }[], warnings: string[]): ImportSummary => ({ imported: list.length, names: list.map((x) => x.name), ids: list.map((x) => x.id), warnings, notes: [] });

/** Points a document at the imported media. What did not arrive is removed cleanly instead of left dangling. */
function remapMedia<T extends Presentation | Theme | Announcement>(doc: T, ids: Map<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => !(isMediaNode(x) && !ids.has(x.mediaId))).map(walk);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      if (k === 'background' && isMediaNode(x) && !ids.has(x.mediaId)) return [k, { type: 'solid', color: '#101418' }];
      if (k === 'mediaId' && typeof x === 'string') return [k, ids.get(x) ?? x];
      if (k === 'imageMediaId') return [k, typeof x === 'string' ? (ids.get(x) ?? null) : null];
      return [k, walk(x)];
    }));
  };
  return walk(doc) as T;
}
/** Tracks that did not arrive are dropped; an item left without any no longer touches the music. */
function remapMusic(music: ServiceItem['music'], ids: Map<string, string>): ServiceItem['music'] {
  if (music?.action !== 'play') return music;
  const mediaIds = music.mediaIds.flatMap((id) => ids.get(id) ?? []);
  return mediaIds.length ? { action: 'play', mediaIds } : null;
}
const isMediaNode = (v: unknown): v is { mediaId: string } => !!v && typeof v === 'object' && 'mediaId' in v && typeof v.mediaId === 'string';
