import { BUILT_IN_THEMES } from '../../src/main/modules/builtin-themes';
import { parseReference } from '../../src/shared/bible-ref';
import { applyThemeToSlide, bibleSlides, localTitle, parseLyrics, referenceOf, songSlides, splitInto } from '../../src/shared/generate';
import { defaultSettings, type ResolvedPassage, type Slide, type Song } from '../../src/shared/model';
import { setLanguage, t, tn } from '../../src/shared/i18n';

const theme = BUILT_IN_THEMES[0]!;
const texts = (s: Slide) => s.elements.flatMap((e) => (e.type === 'text' ? [`${e.role}: ${e.text}`] : []));
const songOf = (text: string, translation: string): Song => ({ id: 's', title: 'T', author: '', copyright: '', ccli: '', key: '', tempo: null, category: '', favorite: false, themeId: null, arrangements: [], createdAt: '', updatedAt: '', sections: [{ id: 'v', kind: 'verse', label: 'Verse 1', text, translation }] });
const slidesOf = (text: string, translation: string, patch = {}) => songSlides(songOf(text, translation), theme, { ...defaultSettings.lyrics, ...patch }, { arrangementId: null });

describe('songs in two languages', () => {
  test('each slide carries the matching lines, whatever the blank lines do', () => {
    expect(slidesOf('нэг\nхоёр\n\nгурав', 'one\ntwo\nthree').map(texts)).toEqual([['lyrics: нэг\nхоёр', 'translation: one\ntwo'], ['lyrics: гурав', 'translation: three']]);
  });
  test('a shorter translation is shared out and nothing is lost or repeated', () => {
    const shown = slidesOf('1\n2\n3\n4\n5\n6', 'a\nb\nc').flatMap(texts).filter((x) => x.startsWith('translation')).map((x) => x.slice(13));
    expect(shown.join('\n').split('\n').filter(Boolean)).toEqual(['a', 'b', 'c']);
  });
  test('switched off, or without a translation, the words keep the whole area', () => {
    for (const s of [slidesOf('a', 'b', { showTranslation: false })[0]!, slidesOf('a', '')[0]!]) {
      expect(texts(s)).toEqual(['lyrics: a']);
      expect(s.elements[0]).toMatchObject(theme.body.box);
    }
  });
  test('the two areas never overlap, also after another theme is applied', () => {
    for (const other of BUILT_IN_THEMES) {
      const [a, b] = applyThemeToSlide(slidesOf('a', 'b')[0]!, other).elements;
      expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
      expect(b!.y + b!.height).toBeLessThanOrEqual(other.body.box.y + other.body.box.height);
    }
  });

  test('long lines are broken for the size they get, so the first language stays the larger one on every theme', () => {
    const long = 'Аугаа их Эзэний хайр энэрэл хязгааргүй юм\nӨглөө бүр шинэчлэгдэн бидний зүрх сэтгэлийг дүүргэж байдаг билээ';
    for (const other of BUILT_IN_THEMES) {
      const [a, b] = songSlides(songOf(long, 'The love of the Lord never ends\nIt is new every morning'), other, defaultSettings.lyrics, { arrangementId: null })[0]!.elements;
      if (a?.type !== 'text' || b?.type !== 'text') throw new Error('two texts expected');
      expect(a.text.replace(/\n/g, ' ')).toBe(long.replace(/\n/g, ' '));
      expect(a.text.split('\n').length * a.style.fontSize * a.style.lineHeight).toBeLessThanOrEqual(a.height);
      expect(a.style.fontSize).toBeGreaterThan(b.style.fontSize);
      expect(b.style.fontSize).toBeGreaterThanOrEqual(Math.min(40, Math.round(a.style.fontSize * 0.9)));
    }
  });
});

describe('readings across chapters', () => {
  const books = [{ number: 43, name: 'John', chapterCount: 21 }];
  test('references', () => {
    expect(parseReference('John 3:36-4:3', books)).toMatchObject({ chapter: 3, verses: [36], to: { chapter: 4, verse: 3 } });
    expect(parseReference('jn 3:16 – 3:18', books)).toMatchObject({ chapter: 3, verses: [16, 17, 18], to: null });
    for (const bad of ['John 4:3-3:36', 'John 3:1-22:1', 'John 3:16-3:2']) expect(parseReference(bad, books)).toBeNull();
    expect(referenceOf('John', [{ chapter: 3, verse: 36 }, { chapter: 4, verse: 1 }, { chapter: 4, verse: 3 }])).toBe('John 3:36–4:3');
  });
  const passage = (second: ResolvedPassage['second'] = null): ResolvedPassage => ({
    translationId: 'x', book: 43, chapter: 3, verses: [36], to: { chapter: 4, verse: 2 }, bookName: 'John', translationCode: 'AAA', copyright: '', reference: '', second,
    content: [{ chapter: 3, verse: 36, text: 'Last.' }, { chapter: 4, verse: 1, text: 'First.' }, { chapter: 4, verse: 2, text: 'Second.' }],
  });
  test('each slide names the verses it shows', () => {
    expect(bibleSlides(passage(), theme, defaultSettings.bible).map(texts)).toEqual([['scripture: 36 Last. 4:1 First.', 'reference: John 3:36–4:1 (AAA)'], ['scripture: 2 Second.', 'reference: John 4:2 (AAA)']]);
  });
  test('a second translation follows verse by verse, and both are named', () => {
    const slides = bibleSlides(passage({ translationCode: 'BBB', copyright: '', content: [{ chapter: 3, verse: 36, text: 'Сүүлчийн.' }, { chapter: 4, verse: 2, text: 'Хоёр дахь.' }] }), theme, defaultSettings.bible);
    expect(slides.map(texts)).toEqual([['scripture: 36 Last. 4:1 First.', 'translation: 36 Сүүлчийн.', 'reference: John 3:36–4:1 (AAA / BBB)'], ['scripture: 2 Second.', 'translation: 2 Хоёр дахь.', 'reference: John 4:2 (AAA / BBB)']]);
  });
  test('a long verse is cut into the same number of parts in both, without losing a word', () => {
    const text = Array.from({ length: 60 }, (_, i) => `үг${i}${i % 9 ? '' : ','}`).join(' ');
    for (const n of [1, 2, 5]) { const parts = splitInto(text, n); expect(parts).toHaveLength(n); expect(parts.join(' ')).toBe(text); }
    expect(splitInto('', 3)).toEqual(['', '', '']);
  });
});

test('translation: parameters, plurals and English as the fallback', () => {
  setLanguage('mn');
  expect([t('Verse {n}', { n: 2 }), t('No such text {x}', { x: 1 })]).toEqual(['2-р бадаг', 'No such text 1']);
  setLanguage('en');
  expect([tn(1, '{n} slide', '{n} slides'), tn(3, '{n} slide', '{n} slides')]).toEqual(['1 slide', '3 slides']);
});

test('new section labels are written in the current language', () => {
  setLanguage('mn');
  try { expect(parseLyrics('Verse 2\na\nChorus 1\nb\nChorus\nc').map((s) => [s.kind, s.label])).toEqual([['verse', '2-р бадаг'], ['chorus', 'Дахилт 1'], ['chorus', 'Дахилт']]); } finally { setLanguage('en'); }
});

test('names stored in English reach the slide in Mongolian; names of one\'s own are left alone', () => {
  setLanguage('mn');
  try {
    const labels = slidesOf('a', '', { showLabels: true }).flatMap((s) => [s.label, ...texts(s)]);
    expect(labels).toEqual(['1-р бадаг', 'lyrics: a', 'label: 1-р бадаг']);
    expect(localTitle('Worship')).not.toMatch(/[A-Za-z]/);
    expect([localTitle('Youth choir'), localTitle('constructor')]).toEqual(['Youth choir', 'constructor']);
  } finally { setLanguage('en'); }
  expect(localTitle('Worship')).toBe('Worship');
});
