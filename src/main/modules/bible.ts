import { z } from 'zod';
import { formatReference, referenceOf } from '../../shared/generate';
import { MAX_PASSAGE_VERSES, uid, type BibleBook, type BibleSearchHit, type BibleTranslation, type BibleVerse, type Passage, type ResolvedPassage, type SavedPassage } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { breathe, nowIso } from '../core/text';
import { t } from '../../shared/i18n';

export const bibleFileSchema = z.object({
  format: z.union([z.literal('Graceland-bible'), z.literal('chancel-bible')]), version: z.literal(1),
  code: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(200), language: z.string().max(40).default(''), copyright: z.string().max(2000).default(''),
  books: z.array(z.object({ number: z.number().int().min(1).max(200), name: z.string().trim().min(1).max(100), chapters: z.array(z.array(z.string().max(5000)).max(300)).min(1).max(200) })).min(1).max(200),
});
export type BibleFile = z.infer<typeof bibleFileSchema>;

const HISTORY_LIMIT = 60;
/** The end of a reading as stored: '4:3', or '' when it stays in its chapter. */
const untilOf = (p: Passage): string => (p.to ? `${p.to.chapter}:${p.to.verse}` : '');
function toOf(until: string): Passage['to'] {
  const [chapter, verse] = until.split(':').map(Number);
  return chapter && verse ? { chapter, verse } : null;
}
interface PassageRow { id: string; translation_id: string; book: number; chapter: number; verses: string; until: string; favorite: number; used_at: string; code: string; book_name: string }

export class Bible {
  constructor(private readonly db: Database) {}

  translations(): BibleTranslation[] {
    return this.db.all<{ id: string; code: string; name: string; language: string; copyright: string; bundled: number; verse_count: number }>(
      'SELECT id, code, name, language, copyright, bundled, verse_count FROM bible_translations WHERE complete = 1 ORDER BY bundled DESC, name',
    ).map((r) => ({ id: r.id, code: r.code, name: r.name, language: r.language, copyright: r.copyright, bundled: !!r.bundled, verseCount: r.verse_count }));
  }

  books(translationId: string): BibleBook[] {
    return this.db.all<BibleBook>(
      'SELECT b.number, b.name, (SELECT count(*) FROM bible_chapters c WHERE c.translation_id = b.translation_id AND c.book = b.number) AS chapterCount FROM bible_books b WHERE b.translation_id = ? ORDER BY b.number', translationId,
    ).map((b) => ({ ...b }));
  }

  chapter(translationId: string, book: number, chapter: number): BibleVerse[] {
    return this.db.all<BibleVerse>('SELECT chapter, verse, text FROM bible_verses WHERE translation_id = ? AND book = ? AND chapter = ? ORDER BY verse', translationId, book, chapter).map((v) => ({ ...v }));
  }

  /** Every word must appear; the last one may be unfinished. */
  search(translationId: string, query: string): BibleSearchHit[] {
    // Same splitting as the index's tokenizer, which then folds case and accents itself.
    const terms = (query.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).slice(0, 12);
    if (!terms.length || terms.join('').length < 2) return [];
    const match = terms.map((term, i) => `"${term}"${i === terms.length - 1 ? '*' : ''}`).join(' ');
    // CROSS JOIN fixes the order: index first. SQLite would otherwise scan the whole translation.
    return this.db.all<BibleSearchHit>(
      `SELECT v.book, b.name AS bookName, v.chapter, v.verse, v.text FROM bible_fts f CROSS JOIN bible_verses v ON v.id = f.rowid
       JOIN bible_books b ON b.translation_id = v.translation_id AND b.number = v.book
       WHERE bible_fts MATCH ? AND +v.translation_id = ? ORDER BY v.book, v.chapter, v.verse LIMIT 300`, match, translationId,
    ).map((h) => ({ ...h }));
  }

  /** `second`: also returns the same verses in another translation, or null when it is the same one, not installed or lacks them. */
  resolve(asked: Passage, o: { record?: boolean; second?: string | null } = {}): ResolvedPassage {
    const translation = this.installed(asked.translationId);
    if (!translation) throw new UserError(t('That Bible translation is not installed.'));
    const p = { ...asked, translationId: translation.id };
    const book = this.books(p.translationId).find((b) => b.number === p.book);
    if (!book) throw new UserError(t('That book is not in {translation}.', { translation: translation.name }));
    const content = this.versesOf(p, book);
    const [first, last] = [content[0], content.at(-1)];
    if (!first || !last) throw new UserError(t('{reference} is not in {translation}.', { reference: formatReference(book.name, p.chapter, p.verses), translation: translation.name }));
    // What is really there, so a verse the translation lacks is never promised.
    const across = first.chapter !== last.chapter;
    const passage: Passage = {
      translationId: p.translationId, book: p.book, chapter: first.chapter, verses: across ? [first.verse] : content.map((v) => v.verse), to: across ? { chapter: last.chapter, verse: last.verse } : null,
    };
    if (o.record ?? true) this.touch(passage);
    return { ...passage, bookName: book.name, translationCode: translation.code, copyright: translation.copyright, reference: referenceOf(book.name, content), content, second: this.second(o.second ?? null, p, content) };
  }

  /** By id, or by code: services from the shared library name translations as "code:web", because ids differ between computers. */
  installed(id: string | null): BibleTranslation | null {
    const all = this.translations();
    return all.find((x) => x.id === id) ?? (id?.startsWith('code:') ? (all.find((x) => `code:${x.code.toLowerCase()}` === id) ?? null) : null);
  }

  private versesOf(p: Passage, book: BibleBook): BibleVerse[] {
    if (!p.to) {
      const wanted = new Set(p.verses);
      return this.chapter(p.translationId, p.book, p.chapter).filter((v) => wanted.has(v.verse));
    }
    const from = p.verses[0]!;
    if (p.to.chapter < p.chapter || (p.to.chapter === p.chapter && p.to.verse < from)) throw new UserError(t('The reading ends before it starts. Check the chapters and verses.'));
    if (p.to.chapter > book.chapterCount) throw new UserError(t('{book} has only {n} chapters.', { book: book.name, n: book.chapterCount }));
    const content = this.range(p.translationId, p.book, p.chapter, from, p.to.chapter, p.to.verse);
    if (content.length > MAX_PASSAGE_VERSES) throw new UserError(t('This reading is longer than {n} verses. Split it into shorter ones.', { n: MAX_PASSAGE_VERSES }));
    return content;
  }

  private range(translationId: string, book: number, chapter: number, verse: number, toChapter: number, toVerse: number): BibleVerse[] {
    return this.db.all<BibleVerse>(
      'SELECT chapter, verse, text FROM bible_verses WHERE translation_id = ? AND book = ? AND (chapter, verse) >= (?, ?) AND (chapter, verse) <= (?, ?) ORDER BY chapter, verse LIMIT ?',
      translationId, book, chapter, verse, toChapter, toVerse, MAX_PASSAGE_VERSES + 1).map((v) => ({ ...v }));
  }

  private second(id: string | null, p: Passage, content: BibleVerse[]): ResolvedPassage['second'] {
    const other = this.installed(id);
    if (!other || other.id === p.translationId) return null;
    const wanted = new Set(content.map((v) => `${v.chapter}:${v.verse}`));
    const [first, last] = [content[0]!, content.at(-1)!];
    const same = this.range(other.id, p.book, first.chapter, first.verse, last.chapter, last.verse).filter((v) => wanted.has(`${v.chapter}:${v.verse}`));
    return same.length ? { translationCode: other.code, copyright: other.copyright, content: same } : null;
  }

  /** Favourites, and the most recent passages. */
  saved(): SavedPassage[] {
    return this.db.all<PassageRow>(
      `SELECT p.*, t.code, b.name AS book_name FROM bible_passages p JOIN bible_translations t ON t.id = p.translation_id
       JOIN bible_books b ON b.translation_id = p.translation_id AND b.number = p.book ORDER BY p.used_at DESC, p.rowid DESC`,
    ).map((r) => {
      const verses = z.array(z.number()).parse(JSON.parse(r.verses));
      const to = toOf(r.until);
      const ends = verses.map((verse) => ({ chapter: r.chapter, verse }));
      return { id: r.id, passage: { translationId: r.translation_id, book: r.book, chapter: r.chapter, verses, to }, reference: referenceOf(r.book_name, to ? [...ends, to] : ends), translationCode: r.code, favorite: !!r.favorite, usedAt: r.used_at };
    });
  }

  setFavorite(p: Passage, favorite: boolean): void {
    const passage = this.resolve(p, { record: false });
    this.db.run(
      `INSERT INTO bible_passages (id, translation_id, book, chapter, verses, until, favorite, in_history, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT (translation_id, book, chapter, verses, until) DO UPDATE SET favorite = excluded.favorite`, uid(), passage.translationId, passage.book, passage.chapter, JSON.stringify(passage.verses), untilOf(passage), Number(favorite), nowIso());
    this.db.run('DELETE FROM bible_passages WHERE favorite = 0 AND in_history = 0');
  }

  clearHistory(): void {
    this.db.tx(() => {
      this.db.run('DELETE FROM bible_passages WHERE favorite = 0');
      this.db.run('UPDATE bible_passages SET in_history = 0');
    });
  }

  removeTranslation(id: string): void {
    const found = this.db.get<{ code: string; bundled: number }>('SELECT code, bundled FROM bible_translations WHERE id = ?', id);
    if (!found) return;
    this.db.tx(() => {
      this.db.run('DELETE FROM bible_translations WHERE id = ?', id);
      // Otherwise the next start would bring a bundled translation back.
      if (found.bundled) this.db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, 'removed')", `bible:${id}`);
    });
  }

  /** True when a bundled translation still has to be (or finish being) installed. */
  needsBundled(id: string): boolean {
    return !this.db.get('SELECT 1 FROM bible_translations WHERE id = ? AND complete = 1', id) && !this.db.get('SELECT 1 FROM meta WHERE key = ?', `bible:${id}`);
  }

  /**
   * One transaction per book with a pause between, so the window stays responsive. The translation is
   * listed only when complete; books already stored are skipped, so an interrupted import resumes.
   */
  async importTranslation(file: BibleFile, opts: { id?: string; bundled?: boolean; cancelled?: () => boolean } = {}): Promise<BibleTranslation> {
    const id = opts.id ?? uid();
    if (!opts.id && this.translations().some((x) => x.code.toLowerCase() === file.code.toLowerCase())) throw new UserError(t('{code} is already installed. Remove it first to import it again.', { code: file.code }));
    if (new Set(file.books.map((b) => b.number)).size !== file.books.length) throw new UserError(t('That Bible file lists the same book twice.'));
    this.db.run('INSERT OR IGNORE INTO bible_translations (id, code, name, language, copyright, bundled) VALUES (?, ?, ?, ?, ?, ?)', id, file.code, file.name, file.language, file.copyright, Number(!!opts.bundled));
    try {
      const done = new Set(this.db.all<{ number: number }>('SELECT number FROM bible_books WHERE translation_id = ?', id).map((b) => b.number));
      for (const book of file.books) {
        if (opts.cancelled?.()) throw new UserError(t('The Bible import was interrupted.'));
        if (done.has(book.number)) continue;
        this.db.tx(() => {
          this.db.run('INSERT INTO bible_books (translation_id, number, name) VALUES (?, ?, ?)', id, book.number, book.name);
          book.chapters.forEach((verses, c) => {
            this.db.run('INSERT INTO bible_chapters (translation_id, book, chapter, verse_count) VALUES (?, ?, ?, ?)', id, book.number, c + 1, verses.length);
            verses.forEach((text, v) => { if (text) this.db.run('INSERT INTO bible_verses (translation_id, book, chapter, verse, text) VALUES (?, ?, ?, ?, ?)', id, book.number, c + 1, v + 1, text); });
          });
        });
        await breathe();
      }
      const count = this.db.get<{ n: number }>('SELECT count(*) AS n FROM bible_verses WHERE translation_id = ?', id)!.n;
      if (!count) throw new UserError(t('No verses were found in that file.'));
      this.db.run('UPDATE bible_translations SET complete = 1, verse_count = ? WHERE id = ?', count, id);
    } catch (e) {
      if (!opts.bundled) this.db.run('DELETE FROM bible_translations WHERE id = ?', id);
      throw e;
    }
    return this.translations().find((x) => x.id === id)!;
  }

  private touch(p: Passage): void {
    this.db.run(
      `INSERT INTO bible_passages (id, translation_id, book, chapter, verses, until, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (translation_id, book, chapter, verses, until) DO UPDATE SET used_at = excluded.used_at, in_history = 1`, uid(), p.translationId, p.book, p.chapter, JSON.stringify(p.verses), untilOf(p), nowIso());
    this.db.run('DELETE FROM bible_passages WHERE favorite = 0 AND rowid NOT IN (SELECT rowid FROM bible_passages ORDER BY used_at DESC, rowid DESC LIMIT ?)', HISTORY_LIMIT);
  }
}
