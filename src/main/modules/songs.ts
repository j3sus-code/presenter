import { z } from 'zod';
import { songSchema, uid, type Song, type SongName, type SongSection } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { breathe, fold, groupBy, nowIso, searchTerms } from '../core/text';
import { t } from '../../shared/i18n';

interface SongRow { id: string; title: string; author: string; copyright: string; ccli: string; key: string; tempo: number | null; category: string; favorite: number; theme_id: string | null; created_at: string; updated_at: string }
interface SectionRow { song_id: string; id: string; kind: SongSection['kind']; label: string; text: string; translation: string }
interface ArrangementRow { song_id: string; id: string; name: string; section_ids: string }

const idList = z.array(z.string());
const COLUMNS = 'id, title, author, copyright, ccli, key, tempo, category, favorite, theme_id, created_at, updated_at';

export interface SongFilter { query?: string; category?: string; favorites?: boolean }

export class Songs {
  constructor(private readonly db: Database) {}

  list(filter: SongFilter = {}): Song[] { return this.hydrate(this.rows<SongRow>(COLUMNS, filter)); }

  /** For lists. Whole songs are too heavy to read for every key typed, in a process that also has to move the slides. */
  names(filter: SongFilter = {}): SongName[] {
    const arrangements = groupBy(this.db.all<{ song_id: string; id: string; name: string }>('SELECT song_id, id, name FROM song_arrangements ORDER BY song_id, position'), (a) => a.song_id);
    return this.rows<Pick<SongRow, 'id' | 'title' | 'author' | 'category' | 'favorite'>>('id, title, author, category, favorite', filter)
      .map((r) => ({ id: r.id, title: r.title, author: r.author, category: r.category, favorite: !!r.favorite, arrangements: (arrangements.get(r.id) ?? []).map(({ id, name }) => ({ id, name })) }));
  }

  private rows<T>(columns: string, filter: SongFilter): T[] {
    const terms = searchTerms(filter.query);
    const where = terms.map(() => 'instr(search, ?) > 0');
    const params: (string | number)[] = [...terms];
    if (filter.category) { where.push('category = ?'); params.push(filter.category); }
    if (filter.favorites) where.push('favorite = 1');
    const phrase = terms.join(' ');
    return this.db.all<T>(
      `SELECT ${columns} FROM songs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${phrase ? '(instr(search_title, ?) = 0), ' : ''}search_title, id`,
      ...params, ...(phrase ? [phrase] : []),
    );
  }

  get(id: string): Song {
    const song = this.find(id);
    if (!song) throw new UserError(t('That song no longer exists.'));
    return song;
  }

  find(id: string): Song | null {
    return this.hydrate(this.db.all<SongRow>(`SELECT ${COLUMNS} FROM songs WHERE id = ?`, id))[0] ?? null;
  }

  save(input: Song): Song {
    const song = songSchema.parse(input);
    const ids = new Set(song.sections.map((s) => s.id));
    if (ids.size !== song.sections.length) throw new UserError(t('Two sections of this song share the same id. Remove one and add it again.'));
    if (new Set(song.arrangements.map((a) => a.id)).size !== song.arrangements.length) throw new UserError(t('Two arrangements of this song share the same id. Remove one and add it again.'));
    // A deleted section must not linger in an arrangement.
    for (const a of song.arrangements) a.sectionIds = a.sectionIds.filter((s) => ids.has(s));
    this.db.tx(() => {
      const existing = this.db.get<{ created_at: string }>('SELECT created_at FROM songs WHERE id = ?', song.id);
      const search = fold([song.title, song.author, song.ccli, song.category, ...song.sections.map((s) => s.text), ...song.sections.map((s) => s.translation)].join(' '));
      this.db.run(
        `INSERT INTO songs (${COLUMNS}, search_title, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, author = excluded.author, copyright = excluded.copyright, ccli = excluded.ccli, key = excluded.key, tempo = excluded.tempo,
         category = excluded.category, favorite = excluded.favorite, theme_id = excluded.theme_id, updated_at = excluded.updated_at, search_title = excluded.search_title, search = excluded.search`,
        song.id, song.title, song.author, song.copyright, song.ccli, song.key, song.tempo, song.category.trim(), Number(song.favorite), song.themeId,
        existing?.created_at ?? nowIso(), nowIso(), fold(song.title), search,
      );
      this.db.run('DELETE FROM song_sections WHERE song_id = ?', song.id);
      this.db.run('DELETE FROM song_arrangements WHERE song_id = ?', song.id);
      song.sections.forEach((s, i) => this.db.run('INSERT INTO song_sections (song_id, id, position, kind, label, text, translation) VALUES (?, ?, ?, ?, ?, ?, ?)', song.id, s.id, i, s.kind, s.label, s.text, s.translation));
      song.arrangements.forEach((a, i) => this.db.run('INSERT INTO song_arrangements (song_id, id, position, name, section_ids) VALUES (?, ?, ?, ?, ?)', song.id, a.id, i, a.name, JSON.stringify(a.sectionIds)));
    });
    return this.get(song.id);
  }

  /** Adds many songs in short batches, so a live output keeps running. Songs already here, word for word, are left out. */
  async addAll(incoming: Song[]): Promise<{ added: Song[]; existing: number; failed: number }> {
    const key = (s: Song) => fold([s.title, ...s.sections.map((x) => x.text)].join(' '));
    const known = new Set(this.list().map(key));
    const added: Song[] = [];
    let [existing, failed] = [0, 0];
    for (let i = 0; i < incoming.length; i += 50) {
      this.db.tx(() => {
        for (const s of incoming.slice(i, i + 50)) {
          if (known.has(key(s))) { existing++; continue; }
          try { added.push(this.save(s)); known.add(key(s)); } catch { failed++; }
        }
      });
      await breathe();
    }
    return { added, existing, failed };
  }

  setFavorite(id: string, favorite: boolean): void {
    if (!this.db.run('UPDATE songs SET favorite = ? WHERE id = ?', Number(favorite), id)) throw new UserError(t('That song no longer exists.'));
  }

  remove(id: string): void { this.db.run('DELETE FROM songs WHERE id = ?', id); }

  private hydrate(rows: SongRow[]): Song[] {
    if (!rows.length) return [];
    // A few songs are looked up by id; for most of the library reading everything is quicker.
    const [clause, params] = rows.length <= 200 ? ['WHERE song_id IN (SELECT value FROM json_each(?))', [JSON.stringify(rows.map((r) => r.id))]] : ['', []];
    const sections = groupBy(this.db.all<SectionRow>(`SELECT song_id, id, kind, label, text, translation FROM song_sections ${clause} ORDER BY song_id, position`, ...params), (s) => s.song_id);
    const arrangements = groupBy(this.db.all<ArrangementRow>(`SELECT song_id, id, name, section_ids FROM song_arrangements ${clause} ORDER BY song_id, position`, ...params), (a) => a.song_id);
    return rows.map((r) => ({
      id: r.id, title: r.title, author: r.author, copyright: r.copyright, ccli: r.ccli, key: r.key, tempo: r.tempo, category: r.category, favorite: !!r.favorite, themeId: r.theme_id,
      sections: (sections.get(r.id) ?? []).map(({ id, kind, label, text, translation }) => ({ id, kind, label, text, translation })),
      arrangements: (arrangements.get(r.id) ?? []).map((a) => ({ id: a.id, name: a.name, sectionIds: idList.parse(JSON.parse(a.section_ids)) })),
      createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }
}

export function blankSong(patch: Partial<Song> & { title: string }): Song {
  return { id: uid(), author: '', copyright: '', ccli: '', key: '', tempo: null, category: '', favorite: false, themeId: null, sections: [], arrangements: [], createdAt: nowIso(), updatedAt: nowIso(), ...patch };
}
