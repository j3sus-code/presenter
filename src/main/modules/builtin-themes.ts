import { baseTextStyle, type Background, type Box, type TextStyle, type Theme, type Transition } from '../../shared/model';

/* Original designs, laid out for 1920x1080. Text keeps at least 4.5:1 against every gradient stop (tested). */

const noShadow = { ...baseTextStyle.shadow, enabled: false };
const style = (s: Partial<TextStyle>): TextStyle => ({ ...structuredClone(baseTextStyle), ...s });
const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });
const gradient = (angle: number, ...stops: [string, number][]): Background => ({ type: 'gradient', angle, stops: stops.map(([color, at]) => ({ color, at })) });
type Part = { box: Box; style: TextStyle };
const theme = (key: Exclude<Theme['category'], 'custom'>, name: string, background: Background, title: Part, body: Part, caption: Part, transition: Transition = { type: 'crossfade', durationMs: 350 }): Theme =>
  ({ id: `builtin-${key}`, name, category: key, builtIn: true, width: 1920, height: 1080, background, title, body, caption, transition, updatedAt: '2025-01-01T00:00:00.000Z' });

export const BUILT_IN_THEMES: readonly Theme[] = [
  // Deep teal, centred, heavy type that reads from the back row.
  theme('worship', 'Still Waters', gradient(165, ['#0B3B47', 0], ['#0F5560', 55], ['#082B36', 100]),
    { box: box(160, 330, 1600, 280), style: style({ fontSize: 120 }) },
    { box: box(140, 110, 1640, 800), style: style({ fontSize: 92, lineHeight: 1.28 }) },
    { box: box(140, 952, 1640, 60), style: style({ fontSize: 32, bold: false, color: '#D3ECEB' }) }),
  // Warm paper and ink, set like a printed page.
  theme('bible', 'Vellum', gradient(180, ['#F6F1E6', 0], ['#EAE1CE', 100]),
    { box: box(200, 130, 1520, 200), style: style({ fontFamily: 'Source Serif 4', fontSize: 96, color: '#2B2119', align: 'left', vAlign: 'bottom', shadow: noShadow }) },
    { box: box(200, 130, 1520, 740), style: style({ fontFamily: 'Source Serif 4', fontSize: 68, bold: false, color: '#2B2119', align: 'left', lineHeight: 1.38, shadow: noShadow }) },
    { box: box(200, 910, 1520, 64), style: style({ fontFamily: 'Source Serif 4', fontSize: 36, italic: true, color: '#7A3418', align: 'left', shadow: noShadow }) }),
  // Charcoal with a brick margin strip; quiet and left-aligned for teaching points.
  theme('sermon', 'Margin Notes', gradient(90, ['#9C3F1E', 0], ['#9C3F1E', 1.6], ['#22262C', 1.6], ['#22262C', 100]),
    { box: box(170, 120, 1560, 220), style: style({ fontFamily: 'IBM Plex Sans', fontSize: 92, align: 'left', vAlign: 'bottom', lineHeight: 1.12, shadow: noShadow }) },
    { box: box(170, 390, 1560, 510), style: style({ fontFamily: 'IBM Plex Sans', fontSize: 58, bold: false, align: 'left', vAlign: 'top', lineHeight: 1.42, color: '#F1EDE6', shadow: noShadow }) },
    { box: box(170, 940, 1560, 56), style: style({ fontFamily: 'IBM Plex Sans', fontSize: 30, bold: false, align: 'left', color: '#F0D9CE', shadow: noShadow }) },
    { type: 'cut', durationMs: 0 }),
  // Bright marigold board, impossible to confuse with lyrics.
  theme('announcement', 'Notice Board', { type: 'solid', color: '#F3BE45' },
    { box: box(140, 120, 1640, 280), style: style({ fontFamily: 'Oswald', fontSize: 124, uppercase: true, align: 'left', vAlign: 'bottom', lineHeight: 1.08, color: '#1D1A12', shadow: noShadow }) },
    { box: box(140, 440, 1640, 470), style: style({ fontFamily: 'IBM Plex Sans', fontSize: 60, bold: false, align: 'left', vAlign: 'top', lineHeight: 1.35, color: '#1D1A12', shadow: noShadow }) },
    { box: box(140, 948, 1640, 56), style: style({ fontFamily: 'IBM Plex Sans', fontSize: 32, align: 'left', color: '#4A3508', shadow: noShadow }) },
    { type: 'slide', durationMs: 450 }),
  // Dusk plum to rose, for concerts, conferences and special evenings.
  theme('event', 'Doors at Seven', gradient(35, ['#3A1240', 0], ['#7E2352', 60], ['#A93A4C', 100]),
    { box: box(160, 230, 1600, 330), style: style({ fontSize: 132, uppercase: true, letterSpacing: 2, lineHeight: 1.08, vAlign: 'bottom' }) },
    { box: box(260, 610, 1400, 290), style: style({ fontFamily: 'Noto Sans', fontSize: 56, bold: false, vAlign: 'top', lineHeight: 1.35 }) },
    { box: box(260, 944, 1400, 56), style: style({ fontFamily: 'Noto Sans', fontSize: 32, color: '#FFE3EA' }) },
    { type: 'fade', durationMs: 700 }),
  // Evergreen with cream and candle gold.
  theme('christmas', 'Evergreen', gradient(200, ['#17513A', 0], ['#0C3325', 100]),
    { box: box(180, 250, 1560, 330), style: style({ fontFamily: 'Lora', fontSize: 128, italic: true, color: '#FBF1DC', lineHeight: 1.15 }) },
    { box: box(180, 120, 1560, 780), style: style({ fontFamily: 'Lora', fontSize: 86, color: '#FBF1DC', lineHeight: 1.32 }) },
    { box: box(180, 944, 1560, 60), style: style({ fontFamily: 'Lora', fontSize: 34, italic: true, color: '#F0CD7C' }) },
    { type: 'fade', durationMs: 900 }),
  // Sunrise, dark type on light.
  theme('easter', 'First Light', gradient(0, ['#FBD3A6', 0], ['#FCE6C4', 45], ['#EAF1F4', 100]),
    { box: box(160, 210, 1600, 330), style: style({ fontFamily: 'Lora', fontSize: 132, color: '#3B1D45', shadow: noShadow, lineHeight: 1.12 }) },
    { box: box(160, 110, 1600, 790), style: style({ fontFamily: 'Lora', fontSize: 88, color: '#3B1D45', shadow: noShadow, lineHeight: 1.3 }) },
    { box: box(160, 944, 1600, 60), style: style({ fontFamily: 'Lora', fontSize: 34, bold: false, color: '#6A2A3D', shadow: noShadow }) },
    { type: 'crossfade', durationMs: 800 }),
  // Loud cobalt with condensed capitals pinned to the lower left.
  theme('youth', 'Frequency', gradient(120, ['#2417C9', 0], ['#5A12C4', 100]),
    { box: box(110, 110, 1700, 380), style: style({ fontFamily: 'Oswald', fontSize: 168, uppercase: true, align: 'left', vAlign: 'top', lineHeight: 1.02, shadow: noShadow }) },
    { box: box(110, 130, 1700, 780), style: style({ fontFamily: 'Oswald', fontSize: 110, uppercase: true, align: 'left', vAlign: 'bottom', lineHeight: 1.14, shadow: noShadow }) },
    { box: box(110, 944, 1700, 60), style: style({ fontFamily: 'Oswald', fontSize: 34, bold: false, uppercase: true, letterSpacing: 3, align: 'left', color: '#D9F75C', shadow: noShadow }) },
    { type: 'slide', durationMs: 280 }),
  // Pale sage and lots of silence around the words.
  theme('prayer', 'Quiet Room', { type: 'solid', color: '#D5DED3' },
    { box: box(320, 330, 1280, 260), style: style({ fontFamily: 'Source Serif 4', fontSize: 104, bold: false, color: '#22352D', shadow: noShadow }) },
    { box: box(320, 200, 1280, 640), style: style({ fontFamily: 'Source Serif 4', fontSize: 70, bold: false, italic: true, color: '#22352D', lineHeight: 1.45, shadow: noShadow }) },
    { box: box(320, 930, 1280, 56), style: style({ fontFamily: 'Source Serif 4', fontSize: 32, bold: false, color: '#3D5548', shadow: noShadow }) },
    { type: 'crossfade', durationMs: 1000 }),
];
