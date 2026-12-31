import { extname } from 'node:path';
import { z } from 'zod';
import { announcementSchema, mediaCategories, presentationSchema, serviceSchema, songSchema, themeSchema, uid, type Service } from '../../../shared/model';
import type { SharedArea } from '../../../shared/sharing';
import type { Database } from '../../core/database';
import type { Announcements } from '../announcements';
import type { Bible } from '../bible';
import type { Media } from '../media';
import type { Presentations } from '../presentations';
import { isSample, isSampleTemplate } from '../seed';
import type { Services } from '../services';
import type { Songs } from '../songs';
import type { Themes } from '../themes';
import { contentHash } from './planner';

export const mediaDataSchema = z.object({
  id: z.string().min(1).max(64), name: z.string().trim().min(1).max(200), category: z.enum(mediaCategories), originalName: z.string().max(260),
  sha256: z.string().regex(/^[0-9a-f]{64}$/), ext: z.string().regex(/^[a-z0-9]{2,5}$/), size: z.number().int().min(1).max(8 * 1024 ** 3),
});
export type MediaData = z.infer<typeof mediaDataSchema>;
export interface LocalDeps { db: Database; songs: Songs; presentations: Presentations; services: Services; announcements: Announcements; themes: Themes; media: Media; bible: Bible }
export interface Local { hash: string; name: string; /** Came with Graceland, never edited. */ sample: boolean }

const SCHEMAS = { songs: songSchema, presentations: presentationSchema, services: serviceSchema, announcements: announcementSchema, themes: themeSchema, media: mediaDataSchema } as const;
const TABLES = { songs: 'songs', presentations: 'presentations', services: 'services', announcements: 'announcements', themes: 'themes' } as const;
export type DocArea = Exclude<SharedArea, 'media'>;
type Doc = Record<string, unknown> & { id: string };
/** What a hash is made of: a media file is its content, its name and its use. */
const hashOf = (area: SharedArea, doc: unknown): string => {
  if (area !== 'media') return contentHash(doc);
  const { name, category, sha256 } = doc as MediaData;
  return contentHash({ name, category, sha256 });
};

/** This computer's documents in the form every computer understands. */
export class LocalLibrary {
  private readonly cache = new Map<string, { stamp: string; local: Local }>();
  constructor(private readonly d: LocalDeps) {}

  forget(): void { this.cache.clear(); }
  /** A decision about this document did not hold: work it out from the start next time. */
  forgetOne(area: SharedArea, id: string): void { this.cache.delete(`${area}:${id}`); }

  /** Ids with something that changes at every save. */
  stamps(area: SharedArea): { id: string; stamp: string }[] {
    if (area === 'media') return this.d.db.all<{ id: string; stamp: string }>("SELECT id, name || '|' || category || '|' || file_sha AS stamp FROM media_assets");
    if (area === 'services') {
      // What a service looks like to others also depends on the translations known here, so they belong to its stamp.
      this.rememberTranslations();
      const known = this.d.db.all<{ id: string; code: string }>('SELECT id, code FROM share_translations ORDER BY id').map((x) => `${x.id}=${x.code}`).join();
      return this.d.db.all<{ id: string; at: string }>('SELECT id, updated_at AS at FROM services').map((r) => ({ id: r.id, stamp: `${r.at}|${known}` }));
    }
    return this.d.db.all<{ id: string; stamp: string }>(`SELECT id, updated_at AS stamp FROM ${TABLES[area]} ${area === 'themes' ? 'WHERE built_in = 0' : ''}`);
  }

  local(area: SharedArea, id: string, stamp: string): Local | null {
    const key = `${area}:${id}`;
    const known = this.cache.get(key);
    if (known?.stamp === stamp) return known.local;
    const doc = this.portable(area, id);
    if (!doc) return null;
    const local: Local = { hash: hashOf(area, doc), name: nameOf(doc), sample: area === 'songs' ? isSample(this.d.songs.get(id)) : area === 'services' && isSampleTemplate(this.d.services.get(id)) };
    // Two saves within the same moment have the same time, so only a time well in the past is trusted.
    if (area === 'media' || Date.now() - Date.parse(stamp.split('|')[0]!) > 2000) this.cache.set(key, { stamp, local });
    return local;
  }
  /** Read again now, for a decision that cannot wait for the next round. */
  hashNow(area: SharedArea, id: string): string | null { const doc = this.portable(area, id); return doc && hashOf(area, doc); }

  /** Songs that a service or presentation needs, so they travel along even when they are samples. */
  neededSongs(): Set<string> {
    return new Set(this.d.db.all<{ id: string }>("SELECT ref_id AS id FROM service_items WHERE type = 'song' UNION SELECT song_id FROM presentations WHERE song_id IS NOT NULL").map((r) => r.id));
  }

  nameOf(area: SharedArea, id: string): string { const doc = this.portable(area, id); return doc ? nameOf(doc) : id; }

  portable(area: SharedArea, id: string): Doc | null {
    switch (area) {
      case 'songs': return this.d.songs.find(id);
      case 'presentations': return this.d.presentations.find(id);
      case 'announcements': return this.d.announcements.find(id);
      case 'themes': { const theme = this.d.themes.find(id); return theme && !theme.builtIn ? theme : null; }
      case 'services': { this.rememberTranslations(); const s = this.d.services.find(id); return s && this.withTranslations(s, (x) => this.codeOf(x)); }
      case 'media': {
        const [m, file] = [this.d.media.find(id), this.d.media.originalFile(id)];
        return m && file ? { id, name: m.name, category: m.category, originalName: m.originalName, sha256: file.sha, ext: extname(file.path).slice(1), size: m.size } satisfies MediaData : null;
      }
    }
  }

  /** What a file from the folder contains, checked like everything that comes from outside. null = not usable. */
  read(area: SharedArea, id: string, data: unknown): { doc: Doc; hash: string } | null {
    const parsed = SCHEMAS[area].safeParse(data);
    if (!parsed.success || parsed.data.id !== id || (area === 'themes' && id.startsWith('builtin-'))) return null;
    return { doc: parsed.data, hash: hashOf(area, parsed.data) };
  }

  /** Stores a document under its own id. Whether it is a favourite here stays as it is. */
  save(area: DocArea, doc: Doc): void {
    switch (area) {
      case 'songs': { const s = songSchema.parse(doc); this.d.songs.save({ ...s, favorite: this.d.songs.find(s.id)?.favorite ?? false }); break; }
      case 'presentations': this.d.presentations.save(presentationSchema.parse(doc)); break;
      case 'announcements': this.d.announcements.save(announcementSchema.parse(doc)); break;
      case 'themes': this.d.themes.save(themeSchema.parse(doc)); break;
      case 'services': this.d.services.save(this.withTranslations(serviceSchema.parse(doc), (x) => this.d.bible.installed(x)?.id ?? x)); break;
    }
  }
  /** A second document with the same content. Returns its id. */
  copy(area: DocArea, id: string, name: string): string {
    const doc = this.portable(area, id)!;
    const copy = { ...doc, id: uid(), [area === 'songs' || area === 'announcements' ? 'title' : 'name']: name };
    this.save(area, copy);
    return copy.id;
  }
  async remove(area: SharedArea, id: string): Promise<void> { await this.d[area].remove(id); }
  updatedAt(area: DocArea, id: string): string | null { return this.d.db.get<{ at: string }>(`SELECT updated_at AS at FROM ${TABLES[area]} WHERE id = ?`, id)?.at ?? null; }

  /** A translation removed later would otherwise be nameless. */
  private rememberTranslations(): void {
    for (const x of this.d.bible.translations()) this.d.db.run('INSERT INTO share_translations (id, code) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET code = excluded.code', x.id, x.code.toLowerCase());
  }
  private codeOf(id: string): string {
    if (id.startsWith('code:')) return id;
    const code = this.d.db.get<{ code: string }>('SELECT code FROM share_translations WHERE id = ?', id)?.code;
    return code ? `code:${code}` : id;
  }
  private withTranslations(s: Service, map: (id: string) => string): Service {
    return { ...s, items: s.items.map((i) => (i.type === 'bible' ? { ...i, passage: { ...i.passage, translationId: map(i.passage.translationId) }, secondTranslationId: i.secondTranslationId && map(i.secondTranslationId) } : i)) };
  }
}
export const nameOf = (doc: Record<string, unknown>): string => String(doc.title ?? doc.name ?? '').slice(0, 200);
