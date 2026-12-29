import { parseLyrics } from '../../shared/generate';
import { uid, type Song, type SongSection } from '../../shared/model';
import { UserError } from '../core/errors';
import { child, childrenOf, parseXml, textOf, type XmlNode } from '../core/xml';
import { blankSong } from './songs';
import { t } from '../../shared/i18n';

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
  if (!sections.length) throw new UserError(t('The file has no lyrics in it.'));
  return blankSong({
    title: (fields.title ?? fileName).trim().slice(0, 200) || t('Untitled song'), author: (fields.author ?? '').slice(0, 300), copyright: (fields.copyright ?? '').slice(0, 500),
    ccli: (fields.ccli ?? '').slice(0, 40), key: (fields.key ?? '').slice(0, 12), tempo: tempoOf(fields.tempo ?? ''), sections,
  });
}

/** What the one-letter section codes of OpenLyrics and OpenLP mean, with a label in the current language. `n` is its number, if any. */
export function sectionOf(code: string, n = ''): Pick<SongSection, 'kind' | 'label'> | null {
  switch (code) {
    case 'v': return { kind: 'verse', label: n ? t('Verse {n}', { n }) : t('Verse') };
    case 'c': return { kind: 'chorus', label: n ? t('Chorus {n}', { n }) : t('Chorus') };
    case 'p': return { kind: 'pre-chorus', label: n ? t('Pre-Chorus {n}', { n }) : t('Pre-Chorus') };
    case 'b': return { kind: 'bridge', label: n ? t('Bridge {n}', { n }) : t('Bridge') };
    case 'e': return { kind: 'outro', label: n ? t('Ending {n}', { n }) : t('Ending') };
    case 'i': return { kind: 'custom', label: n ? t('Intro {n}', { n }) : t('Intro') };
    case 'o': return { kind: 'custom', label: n ? t('Other {n}', { n }) : t('Other') };
    default: return null;
  }
}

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
  if (root.name !== 'song' || !child(root, 'lyrics')) throw new UserError(t('This XML file is not an OpenLyrics song.'));
  const p = child(root, 'properties');
  const field = (name: string) => textOf(child(p, name)).trim();
  const byName = new Map<string, string>();
  const all = childrenOf(child(root, 'lyrics'), 'verse');
  // The same words in other letters are neither the song nor its translation.
  const verses = all.some((v) => !v.attrs.translit) ? all.filter((v) => !v.attrs.translit) : all;
  const [first, second] = new Set(verses.map((v) => v.attrs.lang ?? ''));
  const inLanguage = (lang: string | undefined) => verses.filter((v) => (v.attrs.lang ?? '') === lang).map((v, i) => ({ v, name: v.attrs.name || `#${i}` }));
  const textIn = (v: XmlNode) => childrenOf(v, 'lines').map((l) => lyricText(l).split('\n').map((s) => s.trim()).filter(Boolean).join('\n')).filter(Boolean).join('\n');
  const translations = new Map((second === undefined ? [] : inLanguage(second)).map(({ v, name }) => [name, textIn(v)]));
  const sections: SongSection[] = inLanguage(first).map(({ v, name }) => {
    const m = /^([a-z])(\d*)([a-z]?)$/i.exec(name);
    const { kind, label } = sectionOf(m?.[1]?.toLowerCase() ?? '', `${m?.[2] ?? ''}${m?.[3] ?? ''}`) ?? { kind: 'custom' as const, label: v.attrs.name || t('Section') };
    const section = { id: uid(), kind, label: label.slice(0, 80), text: textIn(v), translation: translations.get(name) ?? '' };
    if (v.attrs.name) byName.set(v.attrs.name, section.id);
    return section;
  }).filter((s) => s.text);
  if (!sections.length) throw new UserError(t('The file has no lyrics in it.'));
  const order = field('verseOrder').split(/\s+/).map((n) => byName.get(n)).filter((id): id is string => !!id && sections.some((s) => s.id === id));
  return blankSong({
    title: (textOf(childrenOf(child(p, 'titles'), 'title')[0]).trim() || fileName).slice(0, 200) || t('Untitled song'),
    author: childrenOf(child(p, 'authors'), 'author').map((a) => textOf(a).trim()).filter(Boolean).join(', ').slice(0, 300),
    copyright: field('copyright').slice(0, 500), ccli: field('ccliNo').slice(0, 40), key: field('key').slice(0, 12), tempo: tempoOf(field('tempo')),
    category: textOf(childrenOf(child(p, 'themes'), 'theme')[0]).trim().slice(0, 80), sections, arrangements: order.length ? [{ id: uid(), name: t('Sung order'), sectionIds: order.slice(0, 300) }] : [],
  });
}
