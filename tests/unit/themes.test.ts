import { BUILT_IN_THEMES } from '../../src/main/modules/builtin-themes';
import { fitSlide, scaleTheme } from '../../src/main/modules/stage';
import { FONT_FAMILIES, slideSchema, themeCategories, themeSchema } from '../../src/shared/model';
import { slide, textElement } from '../fixtures';

const channel = (hex: string, i: number) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('there is one theme for every category and no two look alike', () => {
  expect(BUILT_IN_THEMES.map((t) => t.id).sort()).toEqual(themeCategories.filter((c) => c !== 'custom').map((c) => `builtin-${c}`).sort());
  expect(new Set(BUILT_IN_THEMES.map((t) => JSON.stringify(t.background))).size).toBe(9);
});

describe.each(BUILT_IN_THEMES.map((t) => [t.name, t] as const))('%s', (_name, t) => {
  test('is valid and uses bundled fonts', () => {
    expect(themeSchema.parse(t)).toEqual(t);
    for (const p of [t.title, t.body, t.caption]) expect(FONT_FAMILIES).toContain(p.style.fontFamily);
  });
  test('text has at least 4.5:1 contrast on every part of the background', () => {
    const colors = t.background.type === 'solid' ? [t.background.color] : t.background.type === 'gradient' ? t.background.stops.map((s) => s.color) : [];
    expect(colors.length).toBeGreaterThan(0);
    for (const p of [t.title, t.body, t.caption]) for (const c of colors) expect(contrast(p.style.color, c)).toBeGreaterThanOrEqual(4.5);
  });
  test('keeps 5% margins and the caption clear of the body', () => {
    for (const { box } of [t.title, t.body, t.caption]) {
      expect(box.x).toBeGreaterThanOrEqual(96); expect(box.x + box.width).toBeLessThanOrEqual(1824);
      expect(box.y).toBeGreaterThanOrEqual(54); expect(box.y + box.height).toBeLessThanOrEqual(1026);
    }
    expect(t.body.box.y + t.body.box.height).toBeLessThanOrEqual(t.caption.box.y);
    expect(t.caption.style.fontSize * t.caption.style.lineHeight).toBeLessThanOrEqual(t.caption.box.height);
  });
});

test('a 4:3 slide is centred undistorted on a 16:9 stage', () => {
  const fitted = fitSlide(slide('s', { elements: [{ ...textElement('x'), x: 0, y: 0, width: 1024, height: 768 }] }), { width: 1024, height: 768 }, { width: 1920, height: 1080 });
  expect(fitted.elements[0]).toMatchObject({ x: 240, y: 0, width: 1440, height: 1080 });
  expect(() => slideSchema.parse(fitted)).not.toThrow();
});
test('scaling keeps values inside the schema limits', () => {
  expect(() => themeSchema.parse(scaleTheme(BUILT_IN_THEMES[7]!, 7680, 4320))).not.toThrow();
  expect(() => themeSchema.parse(scaleTheme(BUILT_IN_THEMES[7]!, 320, 240))).not.toThrow();
});
