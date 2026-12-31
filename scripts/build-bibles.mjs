/**
 * Converts source datasets into Graceland's own Bible JSON format (docs/DATABASE_DESIGN.md).
 * Usage: node scripts/build-bibles.mjs <dir with world-english-bible json> <es-kjv verses-1769.js>
 * Run only when refreshing the bundled translations; the output is committed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [webDir, kjvFile] = process.argv.slice(2);
if (!webDir || !kjvFile) { console.error('usage: build-bibles.mjs <webDir> <kjvFile>'); process.exit(2); }

const NAMES = ['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms','Proverbs','Ecclesiastes','Song of Solomon','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
const clean = (s) => s.replace(/\s+/g, ' ').trim();

function emit(file, meta, byBook) {
  let count = 0;
  const books = NAMES.map((name, i) => {
    const chapters = byBook[i];
    if (!chapters?.length) throw new Error(`${meta.code}: no data for ${name}`);
    const filled = Array.from(chapters, (c, n) => {
      if (!c) throw new Error(`${meta.code}: ${name} ${n + 1} missing`);
      return Array.from(c, (v) => { if (v) count++; return v ? clean(v) : ''; });
    });
    return { number: i + 1, name, chapters: filled };
  });
  writeFileSync(join(import.meta.dirname, '..', 'resources', 'bibles', file), JSON.stringify({ format: 'Graceland-bible', version: 1, ...meta, books }));
  console.log(`${meta.code}: ${books.length} books, ${books.reduce((n, b) => n + b.chapters.length, 0)} chapters, ${count} verses`);
}

const web = NAMES.map((name) => {
  const rows = JSON.parse(readFileSync(join(webDir, `${name.toLowerCase().replace(/ /g, '')}.json`), 'utf8'));
  const ch = [];
  for (const r of rows) {
    if (r.value === undefined || !r.verseNumber) continue;
    const c = (ch[r.chapterNumber - 1] ??= []);
    c[r.verseNumber - 1] = `${c[r.verseNumber - 1] ?? ''} ${r.value}`;
  }
  return ch;
});
emit('web.json', { code: 'WEB', name: 'World English Bible', language: 'en', copyright: 'Public domain. "World English Bible" is a trademark of eBible.org.' }, web);

const verses = (await import(pathToFileURL(kjvFile).href)).default;
const kjv = NAMES.map(() => []);
const unknown = new Set();
for (const [ref, raw] of Object.entries(verses)) {
  const m = /^(.*) (\d+):(\d+)$/.exec(ref);
  const i = NAMES.indexOf(m?.[1] === "Solomon's Song" ? 'Song of Solomon' : m?.[1]);
  if (i < 0) { unknown.add(m?.[1] ?? ref); continue; }
  // '#' marks a paragraph; [] marks words the translators supplied; <<>> marks psalm titles / epistle subscriptions.
  const text = raw.replace(/^#\s*/, '').replace(/<<.*?>>/g, '').replace(/[[\]]/g, '');
  (kjv[i][m[2] - 1] ??= [])[m[3] - 1] = text;
}
if (unknown.size) throw new Error(`KJV: unmapped books: ${[...unknown].join(', ')}`);
emit('kjv.json', { code: 'KJV', name: 'King James Version (1769)', language: 'en', copyright: 'Public domain in most countries. Crown copyright applies in the United Kingdom.' }, kjv);
