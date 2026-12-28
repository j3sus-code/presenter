import { parseLyrics } from '../../shared/generate';
import { uid, type Song, type SongSection } from '../../shared/model';
import { UserError } from '../core/errors';
import { child, childrenOf, parseXml, textOf, type XmlNode } from '../core/xml';
import { blankSong } from './songs';

const FIELD = /^\s*(title|author|copyright|ccli|key|tempo)\s*:\s*(.*\S)\s*$/i;
const tempoOf = (s: string): number | null => { const n = Math.round(Number(/\d+(\.\d+)?/.exec(s)?.[0])); return n >= 20 && n <= 300 ? n : null; };

/** Plain text. Optional "Title:", "Author:" … lines come first; the file name is the title otherwise. */
export function songFromText(text: string, fileName: string): Song {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const fields: Record<string, string> = {};
  while (lines.length && (!lines[0]!.trim() || FIELD.test(lines[0]!))) {
    const m = FIELD.exec(lines.shift()!);
    if (m) fields[m[1]!.toLowerCase()] = m[2]!;
  }
  const sections = parseLyrics(lines.join('\n')).filter((s) => s.text);
  if (!sections.length) throw new UserError('The file has no lyrics in it.');
  return blankSong({
    title: (fields.title ?? fileName).trim().slice(0, 200) || 'Untitled song', author: (fields.author ?? '').slice(0, 300), copyright: (fields.copyright ?? '').slice(0, 500),
    ccli: (fields.ccli ?? '').slice(0, 40), key: (fields.key ?? '').slice(0, 12), tempo: tempoOf(fields.tempo ?? ''), sections,
  });
}

export const KINDS: Record<string, [SongSection['kind'], string]> = { v: ['verse', 'Verse'], c: ['chorus', 'Chorus'], p: ['pre-chorus', 'Pre-Chorus'], b: ['bridge', 'Bridge'], e: ['outro', 'Ending'], i: ['custom', 'Intro'], o: ['custom', 'Other'] };

/** Lyrics of one <lines> block: <br/> is a line break; chords and comments are dropped, the words around them kept. */
function lyricText(n: XmlNode): string {
  return n.children.map((c) => {
    if (typeof c === 'string') return c.replace(/\s+/g, ' ');
    if (c.name === 'br') return '\n';
    return c.name === 'comment' ? '' : lyricText(c);
  }).join('');
}

/** https://docs.openlyrics.org */
export function songFromOpenLyrics(source: string, fileName: string): Song {
  const root = parseXml(source);
  if (root.name !== 'song' || !child(root, 'lyrics')) throw new UserError('This XML file is not an OpenLyrics song.');
  const p = child(root, 'properties');
  const field = (name: string) => textOf(child(p, name)).trim();
  const byName = new Map<string, string>();
  const languages = new Set(childrenOf(child(root, 'lyrics'), 'verse').map((v) => v.attrs.lang ?? ''));
  const first = [...languages][0];
  const sections: SongSection[] = childrenOf(child(root, 'lyrics'), 'verse').filter((v) => (v.attrs.lang ?? '') === first).map((v) => {
    const m = /^([a-z])(\d*)([a-z]?)$/i.exec(v.attrs.name ?? '');
    const [kind, base] = KINDS[m?.[1]?.toLowerCase() ?? ''] ?? ['custom', v.attrs.name || 'Section'];
    const text = childrenOf(v, 'lines').map((l) => lyricText(l).split('\n').map((s) => s.trim()).filter(Boolean).join('\n')).filter(Boolean).join('\n');
    const section = { id: uid(), kind, label: `${base}${m?.[2] ? ` ${m[2]}` : ''}${m?.[3] ?? ''}`.slice(0, 80), text };
    if (v.attrs.name) byName.set(v.attrs.name, section.id);
    return section;
  }).filter((s) => s.text);
  if (!sections.length) throw new UserError('The file has no lyrics in it.');
  const order = field('verseOrder').split(/\s+/).map((n) => byName.get(n)).filter((id): id is string => !!id && sections.some((s) => s.id === id));
  return blankSong({
    title: (textOf(childrenOf(child(p, 'titles'), 'title')[0]).trim() || fileName).slice(0, 200) || 'Untitled song',
    author: childrenOf(child(p, 'authors'), 'author').map((a) => textOf(a).trim()).filter(Boolean).join(', ').slice(0, 300),
    copyright: field('copyright').slice(0, 500), ccli: field('ccliNo').slice(0, 40), key: field('key').slice(0, 12), tempo: tempoOf(field('tempo')),
    category: textOf(childrenOf(child(p, 'themes'), 'theme')[0]).trim().slice(0, 80), sections, arrangements: order.length ? [{ id: uid(), name: 'Sung order', sectionIds: order.slice(0, 300) }] : [],
  });
}
