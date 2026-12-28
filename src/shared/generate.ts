/** Pure slide generation: the same input always yields the same slide content (ids excepted). */
import {
  newSlide, newTextElement, uid,
  type Announcement, type BibleOptions, type LyricOptions, type ResolvedPassage, type Slide, type Song, type SongSection, type TextStyle, type Theme,
} from './model';

/** Sections in sung order for an arrangement (repeats included). */
export function arrangedSections(song: Song, arrangementId: string | null): SongSection[] {
  const ids = song.arrangements.find((a) => a.id === arrangementId)?.sectionIds;
  if (!ids?.length) return song.sections;
  return ids.map((id) => song.sections.find((s) => s.id === id)).filter((s): s is SongSection => !!s);
}

/** Characters that fit on one line, from font size and box width. A deliberately simple estimate: the renderer still shrinks to fit. */
export const estimateLineChars = (style: TextStyle, boxWidth: number): number =>
  Math.max(8, Math.floor(boxWidth / (style.fontSize * (style.bold ? 0.6 : 0.54) * (style.uppercase ? 1.15 : 1) + style.letterSpacing)));

/** Splits an over-long line near its middle, preferring punctuation, then a space. Never splits a word. */
export function splitLongLine(line: string, max: number): string[] {
  if (line.length <= max) return [line];
  const mid = line.length / 2;
  let best = -1;
  let bestScore = Infinity;
  for (let i = 1; i < line.length - 1; i++) {
    if (line[i] !== ' ') continue;
    const score = Math.abs(i - mid) - (/[,;:.!?—]/.test(line[i - 1]!) ? line.length * 0.25 : 0);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  if (best < 0) return [line];
  return [...splitLongLine(line.slice(0, best).trim(), max), ...splitLongLine(line.slice(best + 1).trim(), max)];
}

/**
 * Groups lyric lines into slides. A blank line is a break the author asked for and is always honoured.
 * Otherwise lines are shared out evenly, so a 5-line verse at 4 per slide becomes 3+2, not 4+1.
 */
export function chunkLyrics(text: string, linesPerSlide: number, maxChars = Infinity): string[] {
  const out: string[] = [];
  for (const stanza of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = stanza.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const slides = Math.ceil(lines.length / linesPerSlide);
    const base = Math.floor(lines.length / slides);
    let extra = lines.length % slides;
    for (let i = 0; i < lines.length;) {
      const n = base + (extra-- > 0 ? 1 : 0);
      out.push(lines.slice(i, i + n).flatMap((l) => splitLongLine(l, maxChars)).join('\n'));
      i += n;
    }
  }
  return out;
}

const captionText = (theme: Theme, text: string, role: 'label' | 'reference') => newTextElement(text, theme.caption, role);

export function songSlides(song: Song, theme: Theme, options: LyricOptions, pick: { arrangementId: string | null; sectionIds?: string[] | null }): Slide[] {
  const sections = pick.sectionIds
    ? pick.sectionIds.map((id) => song.sections.find((s) => s.id === id)).filter((s): s is SongSection => !!s)
    : arrangedSections(song, pick.arrangementId);
  const style: TextStyle = {
    ...theme.body.style,
    ...(options.fontSize !== null && { fontSize: options.fontSize }),
    ...(options.align && { align: options.align }),
    ...(options.vAlign && { vAlign: options.vAlign }),
  };
  const maxChars = estimateLineChars(style, theme.body.box.width);
  const slides = sections.flatMap((section) =>
    chunkLyrics(section.text, options.linesPerSlide, maxChars).map((text) => {
      const slide = newSlide(theme, section.label);
      if (options.background) slide.background = structuredClone(options.background);
      slide.elements.push(newTextElement(text, { box: theme.body.box, style }, 'lyrics'));
      if (options.showLabels) slide.elements.push(captionText(theme, section.label, 'label'));
      return slide;
    }));
  const credit = [song.author, song.copyright, song.ccli && `CCLI ${song.ccli}`].filter(Boolean).join(' · ');
  if (options.showCopyright && credit && slides[0]) {
    slides[0].elements = slides[0].elements.filter((e) => e.role !== 'label');
    slides[0].elements.push(captionText(theme, credit, 'reference'));
  }
  return slides;
}

/**
 * songSlides with ids derived from the section, its repeat and its position, for slides that go into a Playlist:
 * "Update live" can then find the slide on air again. Saved presentations need songSlides' unique ids instead.
 */
export function stableSongSlides(song: Song, theme: Theme, options: LyricOptions, pick: { arrangementId: string | null; sectionIds?: string[] | null }): Slide[] {
  const order = pick.sectionIds ?? arrangedSections(song, pick.arrangementId).map((s) => s.id);
  const seen = new Map<string, number>();
  let credited = false;
  return order.flatMap((sectionId) => {
    const nth = seen.get(sectionId) ?? 0;
    seen.set(sectionId, nth + 1);
    const part = songSlides(song, theme, { ...options, showCopyright: options.showCopyright && !credited }, { arrangementId: null, sectionIds: [sectionId] });
    credited ||= part.length > 0;
    return part.map((s, chunk) => {
      const id = `${sectionId.slice(-40)}:${nth}:${chunk}`;
      return { ...s, id, elements: s.elements.map((e, n) => ({ ...e, id: `${id}:${n}` })) };
    });
  });
}

export function formatReference(bookName: string, chapter: number, verses: number[]): string {
  const sorted = [...new Set(verses)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]!;
    while (sorted[i + 1] === sorted[i]! + 1) i++;
    parts.push(start === sorted[i] ? `${start}` : `${start}–${sorted[i]}`);
  }
  // The book is Psalms; one of them is a psalm.
  return `${bookName === 'Psalms' ? 'Psalm' : bookName} ${chapter}:${parts.join(', ')}`;
}

/** Splits a verse too long for one slide at sentence, then clause, then word boundaries. */
export function splitVerse(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max + 1);
    let at = -1;
    for (const boundary of [/[.!?]["”’)]*\s/g, /[;:]["”’)]*\s/g, /,\s/g, /\s/g]) {
      for (const m of head.matchAll(boundary)) if (m.index + m[0].length > max * 0.35) at = m.index + m[0].length;
      if (at > 0) break;
    }
    if (at <= 0) at = max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** The translation is always named on every slide, as the reference line or, if that is off, as the slide's label line. */
export function bibleSlides(p: ResolvedPassage, theme: Theme, o: BibleOptions): Slide[] {
  const slides: Slide[] = [];
  let texts: string[] = [];
  let nums: number[] = [];
  const flush = () => {
    if (!texts.length) return;
    const ref = formatReference(p.bookName, p.chapter, nums);
    const slide = newSlide(theme, ref);
    slide.elements.push(newTextElement(texts.join(' '), theme.body, 'scripture'));
    slide.elements.push(captionText(theme, o.showReference ? `${ref} (${p.translationCode})` : p.translationCode, 'reference'));
    slides.push(slide);
    texts = []; nums = [];
  };
  for (const v of p.content) {
    splitVerse(v.text, o.maxChars).forEach((part, i) => {
      const piece = o.showVerseNumbers && i === 0 ? `${v.verse} ${part}` : part;
      const count = new Set(nums).size;
      if (texts.length && (i > 0 || count >= o.versesPerSlide || texts.join(' ').length + piece.length > o.maxChars)) flush();
      texts.push(piece); nums.push(v.verse);
    });
  }
  flush();
  return slides;
}

/** Worship themes centre both the title and the words, which collide when one slide has both. Then the title goes on top and the text below it. */
export function separateTitle(slide: Slide, theme: Theme): Slide {
  const title = slide.elements.find((e) => e.type === 'text' && e.role === 'title');
  const body = slide.elements.find((e) => e.type === 'text' && (e.role === 'body' || e.role === 'announcement'));
  if (!title || !body || title.y >= body.y + body.height || body.y >= title.y + title.height) return slide;
  const at = (y: number, h: number) => ({ y: Math.round(theme.height * y), height: Math.round(theme.height * h) });
  return { ...slide, elements: slide.elements.map((e) => (e === title ? { ...e, ...at(0.08, 0.2) } : e === body ? { ...e, ...at(0.3, 0.54) } : e)) };
}

export function announcementSlide(a: Announcement, theme: Theme): Slide {
  const slide = newSlide(theme, a.title);
  const title = newTextElement(a.title, theme.title, 'title');
  const body = newTextElement(a.body, theme.body, 'announcement');
  if (a.imageMediaId) {
    // Picture on the right, text in the left 52% of the stage.
    const left = Math.round(theme.width * 0.06);
    const w = Math.round(theme.width * 0.46);
    for (const el of [title, body]) { el.x = left; el.width = w; el.style.align = 'left'; }
    slide.elements.push({ type: 'image', id: uid(), role: 'content', mediaId: a.imageMediaId, fit: 'cover', radius: 0, rotation: 0, opacity: 1, x: Math.round(theme.width * 0.57), y: 0, width: theme.width - Math.round(theme.width * 0.57), height: theme.height });
  }
  slide.elements.push(title);
  if (a.body.trim()) slide.elements.push(body);
  slide.autoAdvanceSec = a.displaySec;
  return separateTitle(slide, theme);
}

export function titleSlide(theme: Theme, title: string, subtitle = ''): Slide {
  const slide = newSlide(theme, title);
  slide.elements.push(newTextElement(title, theme.title, 'title'), newTextElement(subtitle, theme.body, 'body'));
  return separateTitle(slide, theme);
}

/** Restyles a slide by element role; position and style follow the theme, words and pictures are untouched. */
export function applyThemeToSlide(slide: Slide, theme: Theme): Slide {
  const part = { title: theme.title, body: theme.body, lyrics: theme.body, scripture: theme.body, announcement: theme.body, reference: theme.caption, label: theme.caption } as const;
  return separateTitle({
    ...slide,
    background: structuredClone(theme.background),
    transition: { ...theme.transition },
    elements: slide.elements.map((el) => {
      const p = el.type === 'text' && el.role in part ? part[el.role as keyof typeof part] : null;
      return el.type === 'text' && p ? { ...el, ...p.box, style: structuredClone(p.style) } : el;
    }),
  }, theme);
}

type SectionKind = SongSection['kind'];
/** Headings in English, Russian and Mongolian. The whole line must be a heading, so a lyric that merely contains the word is safe. */
const SECTION_WORDS: [RegExp, SectionKind, string | null][] = [
  [/^(verse|v)$/, 'verse', 'Verse'], [/^(куплет|бадаг)$/, 'verse', null],
  [/^pre[- ]?chorus$/, 'pre-chorus', 'Pre-Chorus'], [/^(предприпев|пред-припев)$/, 'pre-chorus', null],
  [/^(chorus|refrain)$/, 'chorus', 'Chorus'], [/^(припев|дахилт|дахилга)$/, 'chorus', null],
  [/^bridge$/, 'bridge', 'Bridge'], [/^(бридж|мост|гүүр)$/, 'bridge', null],
  [/^(outro|ending)$/, 'outro', 'Outro'], [/^(концовка|төгсгөл)$/, 'outro', null],
  [/^(tag|intro|interlude|vamp)$/, 'custom', null], [/^(вступление|проигрыш|оршил)$/, 'custom', null],
];
function parseHeading(line: string): Pick<SongSection, 'kind' | 'label'> | null {
  const text = line.trim().replace(/^\[\s*(.*?)\s*\]\s*:?$/, '$1').replace(/\s*:$/, '').normalize('NFC');
  // "Verse 2", "V2", "2 куплет", "1-р бадаг"
  const m = /^(?:(\d{1,2})(?:-?(?:р|й|ый|ой))?\s+)?([\p{L}]+(?:[- ][\p{L}]+)?)\s*(\d{1,2})?$/u.exec(text);
  if (!m || (m[1] && m[3])) return null;
  const hit = SECTION_WORDS.find(([re]) => re.test(m[2]!.toLowerCase()));
  if (!hit) return null;
  const number = m[1] ?? m[3];
  return { kind: hit[1], label: hit[2] ? `${hit[2]}${number ? ` ${number}` : ''}` : text[0]!.toUpperCase() + text.slice(1) };
}

/** What a section's name says it is, in any language Chancel knows. */
export const headingKind = (label: string): SectionKind | null => parseHeading(label)?.kind ?? null;

/** Parses pasted lyrics with headings such as "Verse 1", "[Chorus]", "Bridge:" or "1-р бадаг". Without headings, blank lines separate verses. */
export function parseLyrics(text: string): SongSection[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (!lines.some(parseHeading)) {
    return lines.join('\n').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)
      .map((s, i) => ({ id: uid(), kind: 'verse', label: `Verse ${i + 1}`, text: s }));
  }
  const out: SongSection[] = [];
  let current: SongSection | null = null;
  for (const line of lines) {
    const heading = parseHeading(line);
    if (heading) out.push((current = { id: uid(), ...heading, text: '' }));
    else if (current) current.text += `${line}\n`;
    else if (line.trim()) out.push((current = { id: uid(), kind: 'verse', label: 'Verse 1', text: `${line}\n` }));
  }
  return out.map((s) => ({ ...s, text: s.text.trim() }));
}
