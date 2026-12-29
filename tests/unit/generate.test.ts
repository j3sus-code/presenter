import { announcementSlide, applyThemeToSlide, arrangedSections, bibleSlides, chunkLyrics, formatReference, headingKind, parseLyrics, songSlides, splitLongLine, splitVerse, titleSlide } from '../../src/shared/generate';
import { defaultSettings, slideSchema, type ResolvedPassage, type Slide } from '../../src/shared/model';
import { BUILT_IN_THEMES } from '../../src/main/modules/builtin-themes';
import { announcement, imageElement, slide, song, textElement } from '../fixtures';

const theme = BUILT_IN_THEMES[0]!;
const options = { ...defaultSettings.lyrics, showCopyright: false };
const words = (s: Slide, role: string) => s.elements.filter((e) => e.role === role).map((e) => (e.type === 'text' ? e.text : ''));

describe('lyrics', () => {
  test('lines are shared evenly instead of leaving an orphan', () => {
    expect(chunkLyrics('a\nb\nc\nd\ne', 4)).toEqual(['a\nb\nc', 'd\ne']);
    expect(chunkLyrics('a\nb\nc\nd', 2)).toEqual(['a\nb', 'c\nd']);
  });
  test('blank lines always break; extra whitespace and CRLF do not matter', () => {
    expect(chunkLyrics('a\r\n\r\n  b  \r\nc\n \n\n', 6)).toEqual(['a', 'b\nc']);
    expect(chunkLyrics(' \n ', 2)).toEqual([]);
  });
  test('long lines split between words, preferring punctuation', () => {
    expect(splitLongLine('Amazing grace, how sweet the sound', 25)).toEqual(['Amazing grace,', 'how sweet the sound']);
    expect(splitLongLine('Unsplittablewordwithoutspaces', 10)).toEqual(['Unsplittablewordwithoutspaces']);
    expect(splitLongLine('Их Эзэн минь ариун нэр чинь алдаршиг', 20).join(' ')).toBe('Их Эзэн минь ариун нэр чинь алдаршиг');
  });
  test('an arrangement repeats sections and ignores ids that no longer exist', () => {
    const s = song({ arrangements: [{ id: 'a', name: 'x', sectionIds: ['v1', 'c', 'gone', 'v1'] }] });
    expect(arrangedSections(s, 'a').map((x) => x.id)).toEqual(['v1', 'c', 'v1']);
    expect(arrangedSections(s, null).map((x) => x.id)).toEqual(['v1', 'c']);
  });
  test('credits go on the first slide only and replace its label', () => {
    const slides = songSlides(song(), theme, { ...options, showLabels: true, showCopyright: true }, { arrangementId: null });
    expect(words(slides[0]!, 'reference')).toEqual(['A. Writer · © 2020 Church · CCLI 123']);
    expect(words(slides[0]!, 'label')).toEqual([]);
    expect(words(slides[1]!, 'label')).toEqual(['Chorus']);
    expect(words(slides[1]!, 'reference')).toEqual([]);
  });
  test('options override the theme and leave it untouched', () => {
    const before = JSON.stringify(theme);
    const [s] = songSlides(song(), theme, { ...options, fontSize: 50, align: 'left', vAlign: 'top', background: { type: 'none' } }, { arrangementId: null });
    const lyric = s!.elements[0]!;
    expect(lyric.type === 'text' && [lyric.style.fontSize, lyric.style.align, lyric.style.vAlign]).toEqual([50, 'left', 'top']);
    expect(s!.background).toEqual({ type: 'none' });
    expect(JSON.stringify(theme)).toBe(before);
  });
  test('headings are recognised in several spellings', () => {
    const parsed = parseLyrics('Verse 1\na\n\n[Chorus]\nb\nc\n\nPre-Chorus:\nd\nBridge 2\ne\nTag\nf');
    expect(parsed.map((s) => [s.kind, s.label, s.text])).toEqual([['verse', 'Verse 1', 'a'], ['chorus', 'Chorus', 'b\nc'], ['pre-chorus', 'Pre-Chorus', 'd'], ['bridge', 'Bridge 2', 'e'], ['custom', 'Tag', 'f']]);
  });
  test('without headings, blank lines separate numbered verses', () => {
    expect(parseLyrics('a\nb\n\nc').map((s) => [s.label, s.text])).toEqual([['Verse 1', 'a\nb'], ['Verse 2', 'c']]);
  });
});

describe('scripture', () => {
  const passage = (content: [number, string][]): ResolvedPassage => ({ translationId: 't', book: 43, chapter: 3, verses: content.map(([v]) => v), bookName: 'John', translationCode: 'WEB', copyright: '', reference: '', content: content.map(([verse, text]) => ({ chapter: 3, verse, text })), to: null, second: null });
  const o = { versesPerSlide: 2, maxChars: 100, showVerseNumbers: true, showReference: true, secondTranslationId: null };

  test('references collapse runs and keep gaps', () => {
    expect(formatReference('John', 3, [18, 16, 17, 20])).toBe('John 3:16–18, 20');
    expect(formatReference('Jude', 1, [3])).toBe('Jude 1:3');
    expect(formatReference('Psalms', 23, [1])).toBe('Psalm 23:1');
  });
  test('each slide names the verses it shows and the translation', () => {
    const slides = bibleSlides(passage([[1, 'a'], [2, 'b'], [3, 'c']]), theme, o);
    expect(slides.map((s) => words(s, 'reference')[0])).toEqual(['John 3:1–2 (WEB)', 'John 3:3 (WEB)']);
    expect(words(slides[0]!, 'scripture')).toEqual(['1 a 2 b']);
    expect(words(bibleSlides(passage([[1, 'a']]), theme, { ...o, showReference: false })[0]!, 'reference')).toEqual(['WEB']);
  });
  test('a long verse is split without losing a word and is numbered once', () => {
    const text = 'For God so loved the world, that he gave his only born Son; that whoever believes in him should not perish. But have eternal life, says the Lord.';
    const slides = bibleSlides(passage([[16, text]]), theme, { ...o, maxChars: 60 });
    expect(slides.length).toBeGreaterThan(2);
    expect(slides.map((s) => words(s, 'scripture')[0]).join(' ')).toBe(`16 ${text}`);
  });
  test.each([[60], [80], [200]])('split parts never exceed %i characters', (max) => {
    const text = 'word '.repeat(150).trim();
    const parts = splitVerse(text, max);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(max);
    expect(parts.join(' ')).toBe(text);
  });
  test('text without any space still ends', () => { expect(splitVerse('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]); });
});

test('an announcement with a picture keeps its words clear of it', () => {
  const s = announcementSlide(announcement({ imageMediaId: 'm' }), theme);
  const image = s.elements.find((e) => e.type === 'image')!;
  for (const e of s.elements.filter((x) => x.type === 'text')) expect(e.x + e.width).toBeLessThanOrEqual(image.x);
  expect(s.autoAdvanceSec).toBe(8);
  expect(() => slideSchema.parse(s)).not.toThrow();
});

test('applying a theme restyles by role and keeps the content', () => {
  const lyric = { ...textElement('words'), role: 'lyrics' as const };
  const free = { ...textElement('free'), role: 'content' as const };
  const picture = imageElement('m');
  const out = applyThemeToSlide(slide('s', { elements: [lyric, free, picture], notes: 'n' }), theme);
  expect(out.elements[0]).toMatchObject({ text: 'words', ...theme.body.box, style: theme.body.style });
  expect(out.elements[1]).toEqual(free);
  expect(out.elements[2]).toEqual(picture);
  expect(out).toMatchObject({ id: 's', notes: 'n', background: theme.background });
});

describe('titles and text never overlap, in any built-in theme', () => {
  const overlaps = (s: Slide) => {
    const [a, b] = ['title', 'text'].map((k) => s.elements.find((e) => e.type === 'text' && (k === 'title' ? e.role === 'title' : e.role === 'body' || e.role === 'announcement'))!);
    return a!.y < b!.y + b!.height && b!.y < a!.y + a!.height;
  };
  it.each(BUILT_IN_THEMES.map((t) => [t.name, t] as const))('%s', (_n, t) => {
    expect(overlaps(titleSlide(t, 'Hope', 'Part one'))).toBe(false);
    expect(overlaps(applyThemeToSlide(titleSlide(BUILT_IN_THEMES[0]!, 'Hope', 'Part one'), t))).toBe(false);
  });
});

describe('song headings in Cyrillic', () => {
  it('recognises Mongolian and Russian headings and keeps the author\'s wording', () => {
    const got = parseLyrics('1-р бадаг\nӨглөө бүр\n\nДахилт:\nМагтъя\n\n[2 куплет]\nТекст\n\nПрипев\nСлава');
    expect(got.map((s) => [s.kind, s.label, s.text])).toEqual([
      ['verse', '1-р бадаг', 'Өглөө бүр'], ['chorus', 'Дахилт', 'Магтъя'], ['verse', '2 куплет', 'Текст'], ['chorus', 'Припев', 'Слава'],
    ]);
  });
  it('knows the kind of a section from its name', () => {
    expect(['Дахилт', '2-р бадаг', 'Pre-Chorus', 'My section'].map(headingKind)).toEqual(['chorus', 'verse', 'pre-chorus', null]);
  });
  it('does not mistake lyrics for headings', () => {
    expect(parseLyrics('Bridge over water\nVerse of my heart\nмост любви').map((s) => s.text)).toEqual(['Bridge over water\nVerse of my heart\nмост любви']);
  });
});
