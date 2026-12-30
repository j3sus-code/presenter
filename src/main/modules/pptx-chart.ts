/** Reads the numbers saved in a PowerPoint chart and draws them with ordinary slide elements. Nothing here touches files. */
import { baseTextStyle, uid, type SlideElement } from '../../shared/model';
import { locale } from '../../shared/i18n';
import { child, childrenOf, textOf, type XmlNode } from '../core/xml';

interface Series { name: string; color: string; values: (number | null)[]; percent: boolean; points: Map<number, string>; kind: 'bar' | 'line' | 'pie' }
export interface ChartData { title: string; categories: string[]; series: Series[]; horizontal: boolean; /** The first name stands at the bottom, as PowerPoint draws bars unless told otherwise. */ upwards: boolean; stacked: 'no' | 'yes' | 'percent'; /** Colours for slices that have none of their own: the design's accents, as in PowerPoint. */ slices: string[] }
interface Area { x: number; y: number; width: number; height: number }

const KINDS: Record<string, Series['kind']> = { barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line', pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'pie' };
const ACCENTS = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
const SLICES = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];
/** More than this would fill the slide's 200 objects. */
const MAX_MARKS = 90;

/** null for kinds that are not drawn: area, scatter, radar, stock, surface and mixtures with them. */
export function readChart(root: XmlNode | null, color: (fill: XmlNode | null) => string | null, colors: ReadonlyMap<string, string>): ChartData | null {
  const chart = child(root, 'chart');
  const plotArea = child(chart, 'plotArea');
  const plots = childrenOf(plotArea).filter((n) => n.name.endsWith('Chart'));
  if (!plots.length || plots.some((p) => !KINDS[p.name])) return null;
  const cache = (n: XmlNode | null): { points: Map<number, string>; count: number; format: string } => {
    const from = childrenOf(childrenOf(n)[0]).find((c) => /Cache$/.test(c.name)) ?? childrenOf(n).find((c) => /Lit$/.test(c.name)) ?? null;
    // Categories in several levels: the innermost one names the columns.
    const level = child(from, 'lvl') ?? from;
    return { points: new Map(childrenOf(level, 'pt').map((p) => [Number(p.attrs.idx), textOf(child(p, 'v')).trim()])), count: Number(child(from, 'ptCount')?.attrs.val ?? 0), format: textOf(child(from, 'formatCode')) };
  };
  const series: Series[] = [];
  let categories: string[] = [];
  for (const plot of plots) {
    for (const s of childrenOf(plot, 'ser')) {
      const cat = cache(child(s, 'cat'));
      const val = cache(child(s, 'val'));
      const count = Math.min(500, Math.max(val.count, cat.count));
      if (cat.count > categories.length) categories = Array.from({ length: Math.min(500, cat.count) }, (_, i) => cat.points.get(i) ?? '');
      const spPr = child(s, 'spPr');
      const kind = KINDS[plot.name]!;
      const usual = colors.get(ACCENTS[series.length % 6]!) ?? '#4472C4';
      series.push({
        kind, name: cache(child(s, 'tx')).points.get(0) ?? textOf(child(s, 'tx', 'v')), percent: val.format.includes('%'),
        color: (kind === 'line' ? color(child(spPr, 'ln', 'solidFill')) : color(child(spPr, 'solidFill')))?.slice(0, 7) ?? usual,
        values: Array.from({ length: count }, (_, i) => { const v = val.points.get(i); return v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); }),
        points: new Map(childrenOf(s, 'dPt').flatMap((p) => { const c = color(child(p, 'spPr', 'solidFill')); return c ? [[Number(child(p, 'idx')?.attrs.val), c.slice(0, 7)] as const] : []; })),
      });
    }
  }
  const count = Math.max(0, ...series.map((s) => s.values.length));
  if (!count || series.every((s) => s.values.every((v) => v === null))) return null;
  // Round and straight ones do not share a drawing.
  if (new Set(series.map((s) => s.kind === 'pie')).size > 1) return null;
  const bar = plots.find((p) => KINDS[p.name] === 'bar') ?? null;
  const horizontal = child(bar, 'barDir')?.attrs.val === 'bar';
  if (horizontal && series.some((s) => s.kind === 'line')) return null;
  const grouping = child(bar, 'grouping')?.attrs.val;
  const written = childrenOf(child(chart, 'title', 'tx', 'rich'), 'p').map((p) => childrenOf(p, 'r').map((r) => textOf(child(r, 't'))).join('')).join(' ').trim();
  const automatic = child(chart, 'autoTitleDeleted')?.attrs.val !== '1' && series.length === 1 ? series[0]!.name : '';
  return {
    title: written || automatic, horizontal, upwards: horizontal && child(plotArea, 'catAx', 'scaling', 'orientation')?.attrs.val !== 'maxMin', stacked: grouping === 'stacked' ? 'yes' : grouping === 'percentStacked' ? 'percent' : 'no', series,
    slices: ACCENTS.map((a, i) => colors.get(a) ?? SLICES[i]!),
    categories: Array.from({ length: count }, (_, i) => categories[i] ?? String(i + 1)),
  };
}

const format = (v: number, percent: boolean): string => new Intl.NumberFormat(locale(), { maximumFractionDigits: Math.abs(v) >= 100 || percent ? 1 : 2, ...(percent && { style: 'percent' }) }).format(v);

/** Steps of 1, 2 or 5 that cover the numbers with about four lines. */
export function axis(min: number, max: number): number[] {
  const span = max - min || Math.abs(max) || 1;
  const rough = span / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const from = Math.floor(min / step + 1e-9);
  const to = Math.ceil(max / step - 1e-9);
  return Array.from({ length: Math.max(2, to - from + 1) }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

/** null when there are too many numbers to show plainly. */
export function drawChart(c: ChartData, box: Area, ink: string): { elements: SlideElement[]; pie: { svg: string; box: Area } | null } | null {
  const elements: SlideElement[] = [];
  const size = Math.min(40, Math.max(16, Math.round(Math.min(box.height * 0.055, box.width * 0.04))));
  const base = { rotation: 0, opacity: 1, role: 'content' as const };
  const rect = (a: Area, fill: string) => elements.push({ type: 'shape', id: uid(), ...base, ...a, width: Math.max(1, a.width), height: Math.max(1, a.height), shape: 'rect', fill, stroke: fill, strokeWidth: 0, radius: 0 });
  const text = (value: string, a: Area, align: 'left' | 'center' | 'right' = 'center', fontSize = size, bold = false) => {
    if (value) elements.push({ type: 'text', id: uid(), ...base, role: 'body', ...a, width: Math.max(1, a.width), height: Math.max(1, a.height), text: value.slice(0, 500), style: { ...structuredClone(baseTextStyle), fontFamily: 'Noto Sans', fontSize, bold, color: ink, align, vAlign: 'middle', lineHeight: 1.15, shadow: { ...baseTextStyle.shadow, enabled: false } } });
  };
  const segment = (x1: number, y1: number, x2: number, y2: number, stroke: string, strokeWidth: number) => {
    const width = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
    elements.push({ type: 'shape', id: uid(), ...base, x: (x1 + x2) / 2 - width / 2, y: (y1 + y2) / 2 - strokeWidth / 2, width, height: Math.max(1, strokeWidth), rotation: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI, shape: 'line', fill: stroke, stroke, strokeWidth, radius: 0 });
  };

  const { x, width } = box;
  let { y, height } = box;
  if (c.title) { text(c.title, { x, y, width, height: size * 2 }, 'center', Math.round(size * 1.3), true); y += size * 2.2; height -= size * 2.2; }
  const pie = c.series[0]!.kind === 'pie';
  const named = pie ? [] : c.series.filter((s) => s.name);
  if (named.length > 1) {
    height -= size * 1.8;
    const each = width / named.length;
    named.forEach((s, i) => {
      rect({ x: x + i * each + size * 0.3, y: y + height + size * 0.6, width: size * 0.8, height: size * 0.8 }, s.color);
      text(s.name, { x: x + i * each + size * 1.4, y: y + height + size * 0.2, width: each - size * 1.6, height: size * 1.6 }, 'left');
    });
  }

  if (pie) {
    const s = c.series[0]!;
    const values = s.values.map((v) => Math.max(0, v ?? 0));
    const total = values.reduce((a, b) => a + b, 0);
    if (!total || values.length > 24) return null;
    const colorOf = (i: number) => s.points.get(i) ?? c.slices[i % c.slices.length]!;
    const side = Math.min(height, width * 0.5);
    let from = -Math.PI / 2;
    const point = (angle: number) => `${(100 + 98 * Math.cos(angle)).toFixed(3)} ${(100 + 98 * Math.sin(angle)).toFixed(3)}`;
    const slices = values.map((v, i) => {
      const to = from + (v / total) * 2 * Math.PI;
      const path = v === total ? `<circle cx="100" cy="100" r="98" fill="${colorOf(i)}"/>` : v ? `<path d="M100 100 L${point(from)} A98 98 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)} Z" fill="${colorOf(i)}" stroke="#FFFFFF" stroke-width="1"/>` : '';
      from = to;
      return path;
    }).join('');
    const row = Math.min(size * 1.9, height / values.length);
    const top = y + (height - row * values.length) / 2;
    values.forEach((v, i) => {
      rect({ x: x + side + size, y: top + i * row + row * 0.28, width: row * 0.44, height: row * 0.44 }, colorOf(i));
      const share = format(v / total, true);
      text(`${c.categories[i]}: ${s.percent ? share : `${format(v, false)} (${share})`}`, { x: x + side + size + row * 0.7, y: top + i * row, width: width - side - size - row * 0.7, height: row }, 'left', Math.min(size, Math.round(row * 0.6)));
    });
    return { elements, pie: { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="1000" height="1000">${slices}</svg>`, box: { x, y: y + (height - side) / 2, width: side, height: side } } };
  }

  const n = c.categories.length;
  const bars = c.series.filter((s) => s.kind === 'bar');
  const lines = c.series.filter((s) => s.kind === 'line');
  if (n * c.series.length > MAX_MARKS) return null;
  const sum = (i: number, sign: 1 | -1) => bars.reduce((a, s) => a + Math.max(0, sign * (s.values[i] ?? 0)), 0);
  const whole = (i: number) => sum(i, 1) + sum(i, -1) || 1;
  const single = c.series.flatMap((s) => (s.kind === 'bar' && c.stacked !== 'no' ? [] : s.values.filter((v) => v !== null)));
  const piled = c.stacked === 'no' ? [] : c.categories.flatMap((_, i) => (c.stacked === 'percent' ? [sum(i, 1) / whole(i), -sum(i, -1) / whole(i)] : [sum(i, 1), -sum(i, -1)]));
  const all = [0, ...single, ...piled];
  const ticks = axis(Math.min(...all), Math.max(...all));
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const percent = c.stacked === 'percent' || c.series.every((s) => s.percent);
  const flat = c.horizontal;
  // Room for the numbers along one edge and the names along the other.
  const names = flat ? Math.min(width * 0.3, size * 0.62 * Math.max(...c.categories.map((name) => name.length)) + size) : size * 1.8;
  const numbers = flat ? size * 1.8 : size * 0.62 * Math.max(...ticks.map((v) => format(v, percent).length)) + size;
  const plot = flat ? { x: x + names, y, width: width - names - size, height: height - numbers } : { x: x + numbers, y: y + size * 0.6, width: width - numbers, height: height - names - size * 0.6 };
  const at = (v: number) => (flat ? plot.x + ((v - low) / (high - low)) * plot.width : plot.y + plot.height - ((v - low) / (high - low)) * plot.height);
  const grid = `${ink.slice(0, 7)}40`;
  for (const v of ticks) {
    if (flat) { segment(at(v), plot.y, at(v), plot.y + plot.height, grid, v === 0 ? 3 : 1); text(format(v, percent), { x: at(v) - size * 3, y: plot.y + plot.height, width: size * 6, height: numbers }, 'center', Math.round(size * 0.85)); } else {
      segment(plot.x, at(v), plot.x + plot.width, at(v), grid, v === 0 ? 3 : 1);
      text(format(v, percent), { x, y: at(v) - size, width: numbers - size * 0.4, height: size * 2 }, 'right', Math.round(size * 0.85));
    }
  }
  const slot = (flat ? plot.height : plot.width) / n;
  const labelled = n * c.series.length <= 24;
  const start = (i: number) => (flat ? plot.y : plot.x) + (c.upwards ? n - 1 - i : i) * slot;
  const lanes = c.stacked === 'no' ? Math.max(1, bars.length) : 1;
  const thick = (slot * 0.76) / lanes;
  c.categories.forEach((name, i) => {
    text(name, flat ? { x, y: start(i), width: names - size * 0.4, height: slot } : { x: start(i), y: plot.y + plot.height, width: slot, height: names }, flat ? 'right' : 'center', Math.round(size * 0.9));
    let [up, down] = [0, 0];
    bars.forEach((s, k) => {
      const value = s.values[i];
      if (value === null || value === undefined) return;
      const v = c.stacked === 'percent' ? value / whole(i) : value;
      let from = 0;
      if (c.stacked !== 'no') { if (v >= 0) { from = up; up += v; } else { from = down; down += v; } }
      const [a, b] = [at(from), at(from + v)];
      const across = start(i) + slot * 0.12 + (c.stacked === 'no' ? (c.upwards ? lanes - 1 - k : k) * thick : 0);
      const fill = s.points.get(i) ?? s.color;
      const [near, length] = [Math.min(a, b), Math.abs(b - a)];
      rect(flat ? { x: near, y: across, width: length, height: thick * 0.94 } : { x: across, y: near, width: thick * 0.94, height: length }, fill);
      if (!labelled || c.stacked !== 'no') return;
      const label = format(value, s.percent);
      if (flat) text(label, v >= 0 ? { x: b + size * 0.3, y: across, width: size * 5, height: thick } : { x: b - size * 5.3, y: across, width: size * 5, height: thick }, v >= 0 ? 'left' : 'right', Math.round(size * 0.8));
      else text(label, { x: across - size, y: v >= 0 ? b - size * 1.2 : b, width: thick + size * 2, height: size * 1.2 }, 'center', Math.round(size * 0.8));
    });
  });
  for (const s of lines) {
    const spots = s.values.map((v, i) => (v === null ? null : { x: start(i) + slot / 2, y: at(v), v }));
    spots.forEach((p, i) => { const q = spots[i + 1]; if (p && q) segment(p.x, p.y, q.x, q.y, s.color, Math.max(3, size * 0.16)); });
    for (const p of spots) {
      if (!p) continue;
      const r = size * 0.28;
      elements.push({ type: 'shape', id: uid(), ...base, x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r, shape: 'ellipse', fill: s.color, stroke: s.color, strokeWidth: 0, radius: 0 });
      if (labelled && lines.length === 1 && !bars.length) text(format(p.v, s.percent), { x: p.x - size * 3, y: p.y - size * 1.7, width: size * 6, height: size * 1.2 }, 'center', Math.round(size * 0.8));
    }
  }
  return elements.length <= 190 ? { elements, pie: null } : null;
}
