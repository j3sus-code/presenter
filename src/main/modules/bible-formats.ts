import { xmlTokens } from '../core/xml';
import { UserError } from '../core/errors';
import { breathe, decodeText, parseJson } from '../core/text';
import { bibleFileSchema, type BibleFile } from './bible';
import { t } from '../../shared/i18n';

const OSIS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
const ENGLISH = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation'];
/** Text inside these is commentary, not Scripture. */
const SKIP = new Set(['note', 'title', 'rdg', 'reference', 'figure', 'NOTE', 'CAPTION', 'REMARK', 'XREF', 'MEDIA', 'RF']);
const YIELD_EVERY = 20_000;

type Books = Map<number, { name: string; verses: Map<number, Map<number, string>> }>;

/** Graceland JSON, OSIS XML or Zefania XML. Pauses regularly so a live service is never held up. */
export async function parseBible(buf: Buffer, fallbackName: string): Promise<BibleFile> {
  const text = decodeText(buf);
  if (/^\s*\{/.test(text)) {
    const parsed = bibleFileSchema.safeParse(parseJson(text, t('This Bible file')));
    if (!parsed.success) throw new UserError(t('This JSON file is not in Graceland’s Bible format.'));
    return parsed.data;
  }
  const head = text.slice(0, 4000);
  const books: Books = new Map();
  const meta = { code: '', name: '', language: '', copyright: '' };
  if (/<(\w+:)?osis[\s>]/i.test(head)) await readOsis(text, books, meta);
  else if (/<XMLBIBLE[\s>]/i.test(head)) await readZefania(text, books, meta);
  else throw new UserError(t('This file is not a Bible that Graceland can read. Use Graceland JSON, OSIS XML or Zefania XML.'));
  if (!books.size) throw new UserError(t('No verses were found in that file.'));
  const name = (meta.name || fallbackName).trim().slice(0, 200) || t('Imported Bible');
  const result = bibleFileSchema.safeParse({
    format: 'Graceland-bible', version: 1, name, code: (meta.code || name.split(/\s+/).map((w) => w[0]).join('')).trim().slice(0, 20) || 'BIBLE', language: meta.language.trim().slice(0, 40), copyright: meta.copyright.trim().slice(0, 2000),
    books: [...books].sort(([a], [b]) => a - b).map(([number, b]) => ({
      number, name: b.name,
      chapters: dense(b.verses).map((c) => dense(c ?? new Map<number, string>()).map((v) => (v ?? '').replace(/\s+/g, ' ').trim())),
    })),
  });
  if (!result.success) throw new UserError(t('This Bible file has chapter or verse numbers that make no sense.'));
  return result.data;
}

function dense<T>(m: Map<number, T>): (T | undefined)[] {
  const last = Math.max(0, ...m.keys());
  if (last > 300) throw new UserError(t('This Bible file has chapter or verse numbers that make no sense.'));
  return Array.from({ length: last }, (_, i) => m.get(i + 1));
}

function append(books: Books, number: number, name: string, chapter: number, verse: number, text: string): void {
  let book = books.get(number);
  if (!book) books.set(number, (book = { name, verses: new Map() }));
  let c = book.verses.get(chapter);
  if (!c) book.verses.set(chapter, (c = new Map()));
  c.set(verse, (c.get(verse) ?? '') + text);
}

async function readOsis(text: string, books: Books, meta: { code: string; name: string; language: string; copyright: string }): Promise<void> {
  let at: { code: string; chapter: number; verse: number } | null = null;
  let skip = 0;
  let header: 'name' | 'copyright' | null = null;
  let inHeader = false;
  let bookTitle: { code: string; text: string } | null = null;
  let currentBook = '';
  const names = new Map<string, string>();
  /** Books outside the common 66 follow them, in the order they appear. */
  const extra: string[] = [];
  const add = (v: { code: string; chapter: number; verse: number }, s: string) => {
    let i = OSIS.indexOf(v.code);
    if (i < 0) { if (!extra.includes(v.code)) extra.push(v.code); i = OSIS.length + extra.indexOf(v.code); }
    append(books, i + 1, names.get(v.code) ?? ENGLISH[i] ?? v.code, v.chapter, v.verse, s);
  };
  let n = 0;
  for (const token of xmlTokens(text)) {
    if (++n % YIELD_EVERY === 0) await breathe();
    if (token.type === 'text') {
      if (bookTitle) bookTitle.text += token.text;
      else if (header) meta[header] += token.text;
      else if (at && !skip) add(at, token.text);
      continue;
    }
    if (token.type !== 'close' && token.name === 'osisText') { meta.code = token.attrs.osisIDWork ?? ''; meta.language = token.attrs['xml:lang'] ?? token.attrs.lang ?? ''; }
    if (token.name === 'header') inHeader = token.type === 'open';
    if (inHeader) { header = token.type !== 'open' ? null : token.name === 'title' && !meta.name ? 'name' : token.name === 'rights' && !meta.copyright ? 'copyright' : null; continue; }
    header = null;
    if (token.name === 'div' && token.type === 'open' && token.attrs.type === 'book') { currentBook = token.attrs.osisID ?? ''; at = null; }
    if (token.name === 'verse') {
      const id = /^([^.\s]+)\.(\d+)\.(\d+)/.exec(token.attrs.osisID ?? token.attrs.sID ?? '');
      if (token.type === 'close' || token.attrs.eID) at = null;
      else if (id) { at = { code: id[1]!, chapter: Number(id[2]), verse: Number(id[3]) }; skip = 0; }
      continue;
    }
    if (token.name === 'title' && token.type === 'open' && token.attrs.type === 'main' && !at && currentBook) { bookTitle = { code: currentBook, text: '' }; continue; }
    if (bookTitle && token.name === 'title' && token.type === 'close') { if (bookTitle.text.trim()) names.set(bookTitle.code, bookTitle.text.replace(/\s+/g, ' ').trim().slice(0, 100)); bookTitle = null; continue; }
    if (SKIP.has(token.name)) { if (token.type === 'open') skip++; else if (token.type === 'close') skip = Math.max(0, skip - 1); }
    else if (at && !skip && /^(l|lb|p|lg|br)$/.test(token.name)) add(at, ' ');
  }
}

async function readZefania(text: string, books: Books, meta: { code: string; name: string; language: string; copyright: string }): Promise<void> {
  const FIELDS: Record<string, keyof typeof meta> = { title: 'name', identifier: 'code', language: 'language', rights: 'copyright' };
  let field: keyof typeof meta | null = null;
  let inInfo = false;
  let book = { number: 0, name: '' };
  let chapter = 0;
  let verse = 0;
  let skip = 0;
  let n = 0;
  for (const token of xmlTokens(text)) {
    if (++n % YIELD_EVERY === 0) await breathe();
    if (token.type === 'text') {
      if (field) meta[field] += token.text;
      else if (verse && !skip && book.number && chapter) append(books, book.number, book.name, chapter, verse, token.text);
      continue;
    }
    const open = token.type === 'open';
    if (token.name === 'XMLBIBLE' && open) meta.name = '';
    else if (token.name === 'INFORMATION') { inInfo = open; field = null; }
    else if (inInfo) field = open ? (FIELDS[token.name] ?? null) : null;
    else if (token.name === 'BIBLEBOOK' && open) {
      const number = Number(token.attrs.bnumber);
      if (!Number.isInteger(number) || number < 1 || number > 200) throw new UserError(t('This Bible file has a book without a valid number.'));
      book = { number, name: (token.attrs.bname || token.attrs.bsname || ENGLISH[number - 1] || t('Book {n}', { n: number })).slice(0, 100) };
    } else if (token.name === 'CHAPTER' && open) chapter = Number(token.attrs.cnumber) || 0;
    else if (token.name === 'VERS') { verse = open ? Number(token.attrs.vnumber) || 0 : 0; skip = 0; }
    else if (SKIP.has(token.name)) { if (open) skip++; else if (token.type === 'close') skip = Math.max(0, skip - 1); }
    else if (/^br$/i.test(token.name) && verse && !skip && book.number && chapter) append(books, book.number, book.name, chapter, verse, ' ');
  }
}
