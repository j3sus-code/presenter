import { writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { baseTextStyle, uid, type Background, type Presentation, type Slide, type SlideElement, type TextStyle } from '../../shared/model';
import { UserError } from '../core/errors';
import { child, childrenOf, parseXml, textOf, type XmlNode } from '../core/xml';
import { ZipReader } from '../core/zip';
import type { Media } from './media';
import { drawChart, readChart } from './pptx-chart';
import { blankPresentation } from './presentations';
import { t, tn } from '../../shared/i18n';

const MAX_XML = 32 * 1024 * 1024;
const MAX_PICTURE = 200 * 1024 * 1024;
const MAX_SLIDES = 2000;
const MAX_ELEMENTS = 200;
const LATIN_FONTS: Record<string, string> = { 'times new roman': 'Source Serif 4', georgia: 'Source Serif 4', cambria: 'Source Serif 4', garamond: 'Lora', impact: 'Oswald' };

interface Part { root: XmlNode; rels: Map<string, { target: string; type: string }>; path: string }
/** A place in the file's own units; `rot` in degrees. */
interface Place { x: number; y: number; w: number; h: number; rot: number }
/** Maps a group's own coordinates to the slide's. `ids` names the groups around it, which an animation can address. */
interface Frame { map(p: Place): Place; ids: string[] }
interface Chain { slide: Part; layout: Part | null; master: Part | null; theme: Part | null; colors: Map<string, string> }
/** What the elements of a slide were made from, to show them click by click. */
interface Origin { ids: string[]; paragraphs: string[] | null }
/** `click` 0 = there from the start. */
interface Effect { click: number; spid: string; paragraphs: [number, number] | null }

export interface PptxOptions {
  /** Slide numbers to import; null = all. */
  pages: ReadonlySet<number> | null;
  /** One slide per click of an entrance animation. */
  steps: boolean;
  /** Told of every picture that is stored, so it can be taken back. */
  onMedia?(id: string): void;
  onSlide?(done: number, total: number): void;
  signal?: AbortSignal;
}
export interface DeckInfo { slides: { hidden: boolean; title: string; notes: string }[] }

/** What Graceland leaves out, for the report after an import. */
const LEFT_OUT = {
  slide: (n: number) => tn(n, '{n} slide that could not be read', '{n} slides that could not be read'),
  animation: (n: number) => tn(n, '{n} animation', '{n} animations'),
  transition: (n: number) => tn(n, '{n} slide transition', '{n} slide transitions'),
  background: (n: number) => tn(n, '{n} picture or gradient background', '{n} picture or gradient backgrounds'),
  table: (n: number) => tn(n, '{n} table', '{n} tables'),
  chart: (n: number) => tn(n, '{n} chart', '{n} charts'),
  diagram: (n: number) => tn(n, '{n} SmartArt graphic', '{n} SmartArt graphics'),
  object: (n: number) => tn(n, '{n} embedded object', '{n} embedded objects'),
  line: (n: number) => tn(n, '{n} connector line', '{n} connector lines'),
  text: (n: number) => tn(n, '{n} text box without a position', '{n} text boxes without a position'),
  shape: (n: number) => tn(n, '{n} drawn shape', '{n} drawn shapes'),
  clip: (n: number) => tn(n, '{n} video or sound clip', '{n} video or sound clips'),
  picture: (n: number) => tn(n, '{n} picture', '{n} pictures'),
};
type LeftOut = keyof typeof LEFT_OUT;

const num = (v: string | undefined): number | null => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Reads text, pictures, tables, common charts, simple shapes, backgrounds and notes. Everything else is counted and reported with its slide. */
export async function importPptx(file: string, name: string, media: Media, tempDir: string, options: PptxOptions): Promise<{ presentation: Presentation; /** What was lost. */ warnings: string[]; /** What is good to know. */ notes: string[] }> {
  const zip = await ZipReader.open(file);
  try { return await new PptxReader(zip, media, tempDir, options).read(name); } finally { zip.close(); }
}
/** Number of slides, with their titles and notes, without importing anything. */
export async function inspectPptx(file: string): Promise<DeckInfo> {
  const zip = await ZipReader.open(file);
  try { return await new PptxReader(zip, null, '', { pages: null, steps: false }).inspect(); } finally { zip.close(); }
}
const NOWHERE: Frame = { map: (p) => p, ids: [] };
const BLACK = '#000000';
const CLEAR = '#00000000';
/** Medium Style 2, the one PowerPoint gives a new table, in its colours. Its definition is not saved in the file. */
const TABLE_ACCENTS: Record<string, string> = {
  '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1', '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': 'accent2', '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3',
  '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4', '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5', '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6',
};
const mix = (hex: string, white: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - white) + 255 * white).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const title = (ph: XmlNode | null): boolean => /^(ctrT|t)itle$/.test(ph?.attrs.type ?? '');

class PptxReader {
  private left = new Map<LeftOut, number>();
  private origins = new Map<string, Origin>();
  private readonly pictures = new Map<string, string | null>();
  private readonly parts = new Map<string, Part | null>();
  private readonly warnings: string[] = [];
  private readonly remarks: string[] = [];
  private scale = 1;

  constructor(private readonly zip: ZipReader, private readonly media: Media | null, private readonly tempDir: string, private readonly options: PptxOptions) {}

  private async deck(): Promise<{ root: XmlNode; targets: (string | undefined)[] }> {
    const pres = await this.part('ppt/presentation.xml');
    if (!pres) throw new UserError(t('This is not a PowerPoint presentation (.pptx). Older .ppt files must be saved as .pptx first.'));
    return { root: pres.root, targets: childrenOf(child(pres.root, 'sldIdLst'), 'sldId').map((ref) => pres.rels.get(ref.attrs['r:id'] ?? '')?.target) };
  }

  async inspect(): Promise<DeckInfo> {
    const slides: DeckInfo['slides'] = [];
    for (const target of (await this.deck()).targets) {
      const part = target ? await this.part(target) : null;
      const first = childrenOf(child(part?.root, 'cSld', 'spTree'), 'sp').find((s) => title(child(s, 'nvSpPr', 'nvPr', 'ph')));
      slides.push({ hidden: part?.root.attrs.show === '0', title: paragraphs(child(first, 'txBody')).join(' ').replace(/\s+/g, ' ').trim().slice(0, 200), notes: part ? await this.notes(part) : '' });
      this.parts.clear();
    }
    return { slides };
  }

  async read(name: string): Promise<{ presentation: Presentation; /** What was lost. */ warnings: string[]; /** What is good to know. */ notes: string[] }> {
    const { root, targets } = await this.deck();
    const size = child(root, 'sldSz');
    const [cx, cy] = [num(size?.attrs.cx) ?? 12192000, num(size?.attrs.cy) ?? 6858000];
    if (cx <= 0 || cy <= 0) throw new UserError(t('This PowerPoint file has an invalid slide size.'));
    const wide = cx / cy >= 16 / 9 - 0.01;
    const width = clamp(Math.round(wide ? 1920 : (1080 * cx) / cy), 320, 7680);
    const height = clamp(Math.round(wide ? (1920 * cy) / cx : 1080), 240, 4320);
    this.scale = width / cx;
    const wanted = targets.map((target, i) => ({ target, number: i + 1 })).filter((x) => this.options.pages?.has(x.number) ?? true);
    const slides: Slide[] = [];
    /** What was left out, and the slides it was left out of. */
    const missed = new Map<string, number[]>();
    for (const [i, { target, number }] of wanted.entries()) {
      this.options.signal?.throwIfAborted();
      this.left = new Map();
      const part = target ? await this.part(target) : null;
      if (part) slides.push(...(await this.slide(part, number)));
      else this.count('slide');
      const list = [...this.left].map(([what, n]) => LEFT_OUT[what](n)).join(', ');
      if (list) missed.set(list, [...(missed.get(list) ?? []), number]);
      this.options.onSlide?.(i + 1, wanted.length);
      if (slides.length >= MAX_SLIDES) { slides.length = MAX_SLIDES; this.warnings.push(t('Only the first {n} slides were imported.', { n: MAX_SLIDES })); break; }
    }
    if (!slides.length) throw new UserError(t('No slides were found in this PowerPoint file.'));
    const report = [...missed].map(([list, on]) => tn(on.length, 'Not imported from slide {slides}: {list}.', 'Not imported from slides {slides}: {list}.', { slides: ranges(on), list }));
    return { presentation: blankPresentation({ name: name.trim().slice(0, 200) || t('Imported presentation'), kind: 'general', width, height, slides }), warnings: [...report, ...this.warnings], notes: this.remarks };
  }

  private count(what: LeftOut, n = 1): void { this.left.set(what, (this.left.get(what) ?? 0) + n); }

  private async part(path: string): Promise<Part | null> {
    const known = this.parts.get(path);
    if (known !== undefined) return known;
    let part: Part | null = null;
    if (this.zip.size(path) !== null) {
      const root = parseXml((await this.zip.read(path, MAX_XML)).toString('utf8'));
      const relsPath = `${posix.dirname(path)}/_rels/${posix.basename(path)}.rels`;
      const rels: Part['rels'] = new Map();
      if (this.zip.size(relsPath) !== null) {
        for (const r of childrenOf(parseXml((await this.zip.read(relsPath, MAX_XML)).toString('utf8')), 'Relationship')) {
          if (r.attrs.TargetMode === 'External' || !r.attrs.Id || !r.attrs.Target) continue;
          // Only used to look an entry up inside the archive.
          const target = r.attrs.Target.startsWith('/') ? r.attrs.Target.slice(1) : posix.normalize(posix.join(posix.dirname(path), r.attrs.Target));
          rels.set(r.attrs.Id, { target, type: (r.attrs.Type ?? '').replace(/^.*\//, '') });
        }
      }
      part = { root, rels, path };
    }
    this.parts.set(path, part);
    return part;
  }

  private related(p: Part | null, type: string): Promise<Part | null> {
    const target = p && [...p.rels.values()].find((r) => r.type === type)?.target;
    return target ? this.part(target) : Promise.resolve(null);
  }

  private async notes(part: Part): Promise<string> {
    const notes = await this.related(part, 'notesSlide');
    return childrenOf(child(notes?.root, 'cSld', 'spTree'), 'sp').filter((s) => child(s, 'nvSpPr', 'nvPr', 'ph')?.attrs.type === 'body').map((s) => paragraphs(child(s, 'txBody')).join('\n').trim()).join('\n').slice(0, 20000);
  }

  private async slide(part: Part, number: number): Promise<Slide[]> {
    const layout = await this.related(part, 'slideLayout');
    const master = await this.related(layout, 'slideMaster');
    const theme = await this.related(master, 'theme');
    const chain: Chain = { slide: part, layout, master, theme, colors: this.colors(master, theme) };
    this.origins = new Map();
    const elements: SlideElement[] = [];
    // Logos, bands and lines that belong to the design. Their placeholders are only examples.
    if (part.root.attrs.showMasterSp !== '0') {
      for (const p of [layout?.root.attrs.showMasterSp === '0' ? null : master, layout]) if (p) await this.shapes(child(p.root, 'cSld', 'spTree'), p, chain, NOWHERE, elements, true);
    }
    await this.shapes(child(part.root, 'cSld', 'spTree'), part, chain, NOWHERE, elements);
    if (child(part.root, 'transition') ?? childrenOf(part.root, 'AlternateContent').find((a) => child(a, 'Choice', 'transition'))) this.count('transition');
    const { effects, others } = readTiming(child(part.root, 'timing'));
    const clicks = this.options.steps ? Math.max(0, ...effects.map((e) => e.click)) : 0;
    if (others + (clicks || this.options.steps ? 0 : effects.length)) this.count('animation', others + (clicks || this.options.steps ? 0 : effects.length));
    const heading = elements.find((e) => e.type === 'text' && e.role === 'title');
    const label = ((heading?.type === 'text' ? heading.text.replace(/\s+/g, ' ').trim() : '') || t('Slide {n}', { n: number })).slice(0, 190);
    if (elements.length > MAX_ELEMENTS) this.warnings.push(t('Slide {n} has more than 200 objects; the rest were left out.', { n: number }));
    if (part.root.attrs.show === '0') this.remarks.push(t('Slide {n} was hidden in PowerPoint and is now visible.', { n: number }));
    const background = await this.background(chain);
    const notes = await this.notes(part);
    return Array.from({ length: clicks + 1 }, (_, click) => ({
      id: uid(), label: clicks ? `${label} (${click + 1}/${clicks + 1})` : label, background, transition: { type: 'cut' as const, durationMs: 0 }, autoAdvanceSec: null, notes,
      elements: (clicks ? this.shownAt(click, elements, effects) : elements).slice(0, MAX_ELEMENTS),
    }));
  }

  /** The slide after so many clicks: what still has to appear is missing, and paragraphs to come leave their lines empty. */
  private shownAt(click: number, elements: SlideElement[], effects: Effect[]): SlideElement[] {
    return elements.flatMap((el): SlideElement[] => {
      const from = this.origins.get(el.id)!;
      const mine = effects.filter((e) => from.ids.includes(e.spid));
      if (mine.some((e) => !e.paragraphs && e.click > click)) return [];
      const later = mine.flatMap((e) => (e.paragraphs && e.click > click ? [e.paragraphs] : []));
      if (el.type !== 'text' || !from.paragraphs || !later.length) return [{ ...el, id: uid() }];
      const text = from.paragraphs.map((p, i) => (later.some(([a, b]) => i >= a && i <= b) ? '' : p)).join('\n');
      return text.trim() ? [{ ...el, id: uid(), text: text.slice(0, 20000) }] : [];
    });
  }

  /* ---------- Colours and backgrounds ---------- */

  private colors(master: Part | null, theme: Part | null): Map<string, string> {
    const out = new Map<string, string>();
    for (const c of childrenOf(child(theme?.root, 'themeElements', 'clrScheme'))) {
      const v = childrenOf(c)[0];
      const hex = v?.name === 'srgbClr' ? v.attrs.val : v?.attrs.lastClr;
      if (hex && /^[0-9a-f]{6}$/i.test(hex)) out.set(c.name, `#${hex.toUpperCase()}`);
    }
    const map = child(master?.root, 'clrMap')?.attrs ?? { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
    for (const [alias, name] of Object.entries(map)) { const c = out.get(name); if (c && !out.has(alias)) out.set(alias, c); }
    return out;
  }

  /** `own` stands for "phClr", the colour a design hands to its own fills. */
  private color(fill: XmlNode | null, chain: Chain, own?: string | null): string | null {
    const c = childrenOf(fill).find((n) => /Clr$/.test(n.name));
    if (!c) return null;
    let hex = c.name === 'srgbClr' ? `#${c.attrs.val}` : c.name === 'schemeClr' ? (c.attrs.val === 'phClr' ? own?.slice(0, 7) : chain.colors.get(c.attrs.val ?? '')) : c.name === 'sysClr' ? `#${c.attrs.lastClr}` : undefined;
    if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
    const mod = num(child(c, 'lumMod')?.attrs.val);
    const off = num(child(c, 'lumOff')?.attrs.val) ?? 0;
    // Close to Office's tint maths without a full HSL conversion.
    const tint = num(child(c, 'tint')?.attrs.val);
    const shade = num(child(c, 'shade')?.attrs.val);
    if (tint !== null) hex = mix(hex, 1 - tint / 100000);
    if (shade !== null) hex = `#${[1, 3, 5].map((i) => Math.round((parseInt(hex!.slice(i, i + 2), 16) * shade) / 100000).toString(16).padStart(2, '0')).join('')}`;
    if (mod !== null) hex = `#${[1, 3, 5].map((i) => Math.round(clamp(parseInt(hex!.slice(i, i + 2), 16) * (mod / 100000) + 255 * (off / 100000), 0, 255)).toString(16).padStart(2, '0')).join('')}`;
    const alpha = num(child(c, 'alpha')?.attrs.val);
    return hex.toUpperCase() + (alpha === null || alpha >= 100000 ? '' : Math.round((alpha / 100000) * 255).toString(16).padStart(2, '0').toUpperCase());
  }

  private async background(chain: Chain): Promise<Background> {
    for (const p of [chain.slide, chain.layout, chain.master]) {
      const bg = child(p?.root, 'cSld', 'bg');
      if (!p || !bg) continue;
      const ref = child(bg, 'bgRef');
      const own = this.color(ref, chain);
      const index = (num(ref?.attrs.idx) ?? 0) - 1001;
      const fill = ref ? childrenOf(child(chain.theme?.root, 'themeElements', 'fmtScheme', 'bgFillStyleLst'))[index] : childrenOf(child(bg, 'bgPr')).find((n) => /Fill$/.test(n.name));
      const made = fill ? await this.backgroundFrom(fill, ref ? chain.theme : p, chain, own) : null;
      if (made) return made;
      if (own) return { type: 'solid', color: own.slice(0, 7) };
      if (fill?.name !== 'noFill') this.count('background');
      break;
    }
    return { type: 'solid', color: chain.colors.get('bg1') ?? '#FFFFFF' };
  }

  private async backgroundFrom(fill: XmlNode, part: Part | null, chain: Chain, own: string | null): Promise<Background | null> {
    if (fill.name === 'solidFill') { const color = this.color(fill, chain, own); return color ? { type: 'solid', color: color.slice(0, 7) } : null; }
    if (fill.name === 'gradFill') {
      const stops = childrenOf(child(fill, 'gsLst'), 'gs').flatMap((g) => { const color = this.color(g, chain, own); return color ? [{ color, at: clamp((num(g.attrs.pos) ?? 0) / 1000, 0, 100) }] : []; }).sort((a, b) => a.at - b.at);
      if (stops.length < 2) return null;
      // Office counts the direction from the right, CSS from the top. Round gradients become straight ones.
      return { type: 'gradient', angle: (((num(child(fill, 'lin')?.attrs.ang) ?? 5400000) / 60000 + 90) % 360 + 360) % 360, stops: stops.length <= 6 ? stops : [0, 1, 2, 3, 4, 5].map((i) => stops[Math.round((i * (stops.length - 1)) / 5)]!) };
    }
    if (fill.name === 'blipFill') {
      const target = part?.rels.get(child(fill, 'blip')?.attrs['r:embed'] ?? '')?.target;
      const mediaId = target ? await this.importPicture(target) : null;
      return mediaId ? { type: 'image', mediaId, fit: 'cover', dim: 0 } : null;
    }
    return null;
  }

  /* ---------- Shapes ---------- */

  /** Adds elements and remembers which object of the file they came from. */
  private add(out: SlideElement[], node: XmlNode | null, frame: Frame, elements: SlideElement[], lines: string[] | null = null): void {
    const id = childrenOf(node).map((n) => child(n, 'cNvPr')?.attrs.id).find((x) => x);
    for (const e of elements) {
      out.push(e);
      this.origins.set(e.id, { ids: id ? [id, ...frame.ids] : frame.ids, paragraphs: e.type === 'text' ? lines : null });
    }
  }

  private async shapes(tree: XmlNode | null, part: Part, chain: Chain, frame: Frame, out: SlideElement[], design = false): Promise<void> {
    for (const node of childrenOf(tree)) {
      if (design && childrenOf(node).some((n) => child(n, 'nvPr', 'ph'))) continue;
      switch (node.name) {
        case 'sp': this.shape(node, chain, frame, out); break;
        case 'pic': await this.picture(node, part, frame, out); break;
        case 'cxnSp': this.connector(node, chain, frame, out); break;
        case 'grpSp': await this.shapes(node, part, chain, this.inside(node, frame), out, design); break;
        case 'graphicFrame': await this.graphic(node, part, chain, frame, out); break;
        // The newer form is for programs that know it; the file says itself what others should show.
        case 'AlternateContent': await this.shapes(child(node, 'Fallback'), part, chain, frame, out, design); break;
      }
    }
  }

  private inside(group: XmlNode, frame: Frame): Frame {
    const x = child(group, 'grpSpPr', 'xfrm');
    const ids = [child(group, 'nvGrpSpPr', 'cNvPr')?.attrs.id ?? '', ...frame.ids];
    const [off, ext, chOff, chExt] = ['off', 'ext', 'chOff', 'chExt'].map((n) => child(x, n)?.attrs ?? {}) as [Record<string, string>, Record<string, string>, Record<string, string>, Record<string, string>];
    if (!x) return { ...frame, ids };
    const [ox, oy, w, h] = [num(off.x) ?? 0, num(off.y) ?? 0, num(ext.cx) ?? 1, num(ext.cy) ?? 1];
    const [sx, sy] = [w / (num(chExt.cx) || w || 1), h / (num(chExt.cy) || h || 1)];
    const rot = (num(x.attrs.rot) ?? 0) / 60000;
    const [cos, sin] = [Math.cos((rot * Math.PI) / 180), Math.sin((rot * Math.PI) / 180)];
    return {
      ids,
      map: (p) => {
        const inner = { x: ox + (p.x - (num(chOff.x) ?? 0)) * sx, y: oy + (p.y - (num(chOff.y) ?? 0)) * sy, w: p.w * sx, h: p.h * sy };
        // The group turns as one: each part moves around its centre and turns with it.
        const [dx, dy] = [inner.x + inner.w / 2 - (ox + w / 2), inner.y + inner.h / 2 - (oy + h / 2)];
        const [mx, my] = [ox + w / 2 + dx * cos - dy * sin, oy + h / 2 + dx * sin + dy * cos];
        return frame.map({ ...inner, x: mx - inner.w / 2, y: my - inner.h / 2, rot: p.rot + rot });
      },
    };
  }

  private box(xfrm: XmlNode | null, f: Frame) {
    const [off, ext] = [child(xfrm, 'off')?.attrs, child(xfrm, 'ext')?.attrs];
    if (!off || !ext) return null;
    const p = f.map({ x: num(off.x) ?? 0, y: num(off.y) ?? 0, w: num(ext.cx) ?? 0, h: num(ext.cy) ?? 0, rot: (num(xfrm!.attrs.rot) ?? 0) / 60000 });
    const s = this.scale;
    return { x: clamp(p.x * s, -8000, 8000), y: clamp(p.y * s, -8000, 8000), width: clamp(p.w * s, 1, 16000), height: clamp(p.h * s, 1, 16000), rotation: p.rot % 360 };
  }

  private outline(pr: XmlNode | null, style: XmlNode | null, chain: Chain): { stroke: string; strokeWidth: number } | null {
    const ln = child(pr, 'ln');
    if (child(ln, 'noFill')) return null;
    const ref = child(style, 'lnRef');
    const own = ref && ref.attrs.idx !== '0' ? this.color(ref, chain) : null;
    const stroke = this.color(child(ln, 'solidFill'), chain, own) ?? own;
    return stroke ? { stroke, strokeWidth: clamp(Math.max(1, (num(ln?.attrs.w) ?? 9525) * this.scale), 1, 100) } : null;
  }

  private connector(node: XmlNode, chain: Chain, frame: Frame, out: SlideElement[]): void {
    const pr = child(node, 'spPr');
    const xfrm = child(pr, 'xfrm');
    const box = this.box(xfrm, frame);
    const line = this.outline(pr, child(node, 'style'), chain);
    if (!box || !line || !/^(line|straightConnector1)$/.test(child(pr, 'prstGeom')?.attrs.prst ?? 'line')) { this.count('line'); return; }
    this.add(out, node, frame, [this.line(box, (xfrm!.attrs.flipV === '1') !== (xfrm!.attrs.flipH === '1'), line)]);
  }

  /** From one corner of the box to the opposite one. */
  private line(box: { x: number; y: number; width: number; height: number; rotation: number }, rising: boolean, { stroke, strokeWidth }: { stroke: string; strokeWidth: number }): SlideElement {
    const [w, h] = [box.width <= 1 ? 0 : box.width, box.height <= 1 ? 0 : box.height];
    const length = Math.max(1, Math.hypot(w, h));
    const angle = (Math.atan2(rising ? -h : h, w) * 180) / Math.PI + box.rotation;
    return { type: 'shape', id: uid(), shape: 'line', x: box.x + box.width / 2 - length / 2, y: box.y + box.height / 2 - strokeWidth / 2, width: length, height: strokeWidth, rotation: angle % 360, opacity: 1, role: 'content', fill: stroke, stroke, strokeWidth, radius: 0 };
  }

  /** The layout's and master's version of a placeholder, which supply whatever the slide leaves out. */
  private inherited(ph: XmlNode | null, chain: Chain): XmlNode[] {
    if (!ph) return [];
    const type = ph.attrs.type ?? 'body';
    const same = (a: string, b: string) => a === b || (/^(ctrT|t)itle$/.test(a) && /^(ctrT|t)itle$/.test(b)) || (/^(body|subTitle|obj)$/.test(a) && /^(body|subTitle|obj)$/.test(b));
    return [chain.layout, chain.master].flatMap((p) => {
      const all = childrenOf(child(p?.root, 'cSld', 'spTree'), 'sp').map((s) => ({ s, ph: child(s, 'nvSpPr', 'nvPr', 'ph') })).filter((x) => x.ph);
      const hit = (ph.attrs.idx && p === chain.layout ? all.find((x) => x.ph!.attrs.idx === ph.attrs.idx) : undefined) ?? all.find((x) => same(x.ph!.attrs.type ?? 'body', type));
      return hit ? [hit.s] : [];
    });
  }

  private shape(node: XmlNode, chain: Chain, frame: Frame, out: SlideElement[]): void {
    const ph = child(node, 'nvSpPr', 'nvPr', 'ph');
    if (ph && /^(dt|ftr|sldNum)$/.test(ph.attrs.type ?? '')) return;
    const bases = this.inherited(ph, chain);
    const own = this.box(child(node, 'spPr', 'xfrm'), frame);
    const box = own ?? bases.map((b) => this.box(child(b, 'spPr', 'xfrm'), NOWHERE)).find((b) => b) ?? null;
    const lines = paragraphs(child(node, 'txBody'));
    const text = lines.join('\n').trim();
    const pr = child(node, 'spPr');
    const look = child(node, 'style');
    const geometry = child(pr, 'prstGeom')?.attrs.prst ?? 'rect';
    const ref = child(look, 'fillRef');
    const gradient = childrenOf(child(pr, 'gradFill', 'gsLst'), 'gs');
    const fill = child(pr, 'noFill') ? null : this.color(child(pr, 'solidFill'), chain) ?? this.color(gradient[Math.floor(gradient.length / 2)] ?? null, chain) ?? (ref && ref.attrs.idx !== '0' ? this.color(ref, chain) : null);
    const line = this.outline(pr, look, chain);
    if (!box) { if (text) this.count('text'); return; }
    const made: SlideElement[] = [];
    if (geometry === 'line' && line) made.push(this.line(box, child(pr, 'xfrm')?.attrs.flipV === '1', line));
    else if ((fill || line) && /^(rect|roundRect|ellipse|flowChartProcess|flowChartConnector)$/.test(geometry) && !child(pr, 'custGeom')) {
      const round = /^(ellipse|flowChartConnector)$/.test(geometry);
      made.push({ type: 'shape', id: uid(), ...box, opacity: 1, role: 'content', shape: round ? 'ellipse' : 'rect', fill: fill ?? CLEAR, stroke: line?.stroke ?? BLACK, strokeWidth: line?.strokeWidth ?? 0, radius: geometry === 'roundRect' ? Math.min(1000, Math.min(box.width, box.height) * 0.167) : 0 });
    } else if (fill || line || (!ph && !text && !child(node, 'nvSpPr', 'cNvSpPr')?.attrs.txBox)) this.count('shape');
    this.add(out, node, frame, made);
    if (!text) return;
    // Inside a drawn shape the words keep the distance to its edge that PowerPoint gives them.
    const body = child(node, 'txBody', 'bodyPr');
    const inset = (side: string, usual: number) => (made.length ? (num(body?.attrs[side]) ?? usual) * this.scale : 0);
    const [l, r, top, bottom] = [inset('lIns', 91440), inset('rIns', 91440), inset('tIns', 45720), inset('bIns', 45720)];
    const inner = !box.rotation && box.width > l + r + 10 && box.height > top + bottom + 10 ? { ...box, x: box.x + l, y: box.y + top, width: box.width - l - r, height: box.height - top - bottom } : box;
    this.add(out, node, frame, [{ type: 'text', id: uid(), ...inner, opacity: 1, role: title(ph) ? 'title' : 'body', text: text.slice(0, 20000), style: this.style(node, bases, ph, title(ph), chain) }], lines);
  }

  /** One style per box: that of its first words. */
  private style(node: XmlNode, bases: XmlNode[], ph: XmlNode | null, heading: boolean, chain: Chain): TextStyle {
    const body = child(node, 'txBody');
    const first = childrenOf(body, 'p').find((p) => childrenOf(p, 'r').some((r) => textOf(child(r, 't')).trim())) ?? null;
    const level = `lvl${(num(child(first, 'pPr')?.attrs.lvl) ?? 0) + 1}pPr`;
    const masterStyle = child(chain.master?.root, 'txStyles', heading ? 'titleStyle' : ph ? 'bodyStyle' : 'otherStyle', level);
    const lists = [child(body, 'lstStyle', level), ...bases.map((b) => child(b, 'txBody', 'lstStyle', level)), masterStyle];
    const runs = [child(childrenOf(first, 'r').find((r) => textOf(child(r, 't')).trim()), 'rPr'), child(first, 'pPr', 'defRPr'), ...lists.map((l) => child(l, 'defRPr'))];
    const pick = <T>(list: (XmlNode | null)[], read: (n: XmlNode) => T | null | undefined): T | null => { for (const n of list) { const v = n && read(n); if (v !== null && v !== undefined) return v; } return null; };
    const flag = (key: string) => { const v = pick(runs, (n) => n.attrs[key]); return v === '1' || v === 'true'; };
    const shrink = (num(child(body, 'bodyPr', 'normAutofit')?.attrs.fontScale) ?? 100000) / 100000;
    const points = (pick(runs, (n) => num(n.attrs.sz)) ?? (heading ? 4400 : ph ? 2800 : 1800)) / 100;
    const align = pick([child(first, 'pPr'), ...lists], (n) => n.attrs.algn);
    const anchor = pick([child(body, 'bodyPr'), ...bases.map((b) => child(b, 'txBody', 'bodyPr'))], (n) => n.attrs.anchor);
    const font = (pick(runs, (n) => child(n, 'latin')?.attrs.typeface) ?? '').toLowerCase();
    return {
      ...structuredClone(baseTextStyle), fontFamily: LATIN_FONTS[font] ?? 'Noto Sans', fontSize: clamp(Math.round(points * 12700 * this.scale * shrink), 8, 400), bold: flag('b'), italic: flag('i'),
      underline: !/^(none)?$/.test(pick(runs, (n) => n.attrs.u) ?? ''), uppercase: pick(runs, (n) => n.attrs.cap) === 'all',
      color: this.color(child(runs[0], 'solidFill'), chain) ?? this.color(child(node, 'style', 'fontRef'), chain) ?? pick(runs, (n) => this.color(child(n, 'solidFill'), chain)) ?? chain.colors.get('tx1') ?? '#000000',
      align: align === 'ctr' ? 'center' : align === 'r' ? 'right' : align === 'just' ? 'justify' : 'left', vAlign: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
      lineHeight: 1.2, shadow: { ...baseTextStyle.shadow, enabled: false },
    };
  }

  private async picture(node: XmlNode, part: Part, frame: Frame, out: SlideElement[]): Promise<void> {
    if (child(node, 'nvPicPr', 'nvPr', 'videoFile') || child(node, 'nvPicPr', 'nvPr', 'audioFile')) this.count('clip');
    const target = part.rels.get(child(node, 'blipFill', 'blip')?.attrs['r:embed'] ?? '')?.target;
    const box = this.box(child(node, 'spPr', 'xfrm'), frame);
    const mediaId = target && box ? await this.importPicture(target) : null;
    if (!mediaId || !box) { this.count('picture'); return; }
    const crop = child(node, 'blipFill', 'srcRect');
    this.add(out, node, frame, [{ type: 'image', id: uid(), ...box, opacity: 1, role: 'content', mediaId, fit: crop && Object.keys(crop.attrs).length ? 'cover' : 'fill', radius: 0 }]);
  }

  /* ---------- Tables, charts and diagrams ---------- */

  private async graphic(node: XmlNode, part: Part, chain: Chain, frame: Frame, out: SlideElement[]): Promise<void> {
    const data = child(node, 'graphic', 'graphicData');
    const uri = data?.attrs.uri ?? '';
    const box = this.box(child(node, 'xfrm'), frame);
    const picture = childrenOf(child(data, 'oleObj'), 'pic')[0] ?? child(child(data, 'AlternateContent', 'Fallback'), 'oleObj', 'pic');
    if (uri.endsWith('/table') && box) { await this.table(node, child(data, 'tbl'), box, chain, frame, out); return; }
    if (uri.endsWith('/chart') && box) {
      const target = part.rels.get(child(data, 'chart')?.attrs['r:id'] ?? '')?.target;
      const chart = target ? readChart((await this.part(target))?.root ?? null, (n) => this.color(n, chain), chain.colors) : null;
      const made = chart && drawChart(chart, box, chain.colors.get('tx1') ?? BLACK);
      if (made) {
        const slices = made.pie && (await this.importSvg(made.pie.svg));
        this.add(out, node, frame, [...(slices ? [{ type: 'image' as const, id: uid(), ...made.pie!.box, rotation: 0, opacity: 1, role: 'content' as const, mediaId: slices, fit: 'contain' as const, radius: 0 }] : []), ...made.elements]);
        return;
      }
    }
    if (uri.endsWith('/diagram') && box) {
      const drawing = await this.diagram(data, part);
      const at = child(node, 'xfrm', 'off')?.attrs;
      if (drawing) { await this.shapes(child(drawing.root, 'spTree'), drawing, chain, { ids: [child(node, 'nvGraphicFramePr', 'cNvPr')?.attrs.id ?? '', ...frame.ids], map: (p) => frame.map({ ...p, x: p.x + (num(at?.x) ?? 0), y: p.y + (num(at?.y) ?? 0) }) }, out); return; }
    }
    // An embedded object carries a picture of itself.
    if (picture && box) { await this.picture(picture, part, frame, out); return; }
    this.count(uri.endsWith('/table') ? 'table' : /chart/i.test(uri) ? 'chart' : uri.endsWith('/diagram') ? 'diagram' : 'object');
  }

  /** SmartArt is saved a second time as ordinary shapes. */
  private async diagram(data: XmlNode | null, part: Part): Promise<Part | null> {
    const model = part.rels.get(child(data, 'relIds')?.attrs['r:dm'] ?? '')?.target;
    const root = model ? (await this.part(model))?.root : null;
    const relId = childrenOf(child(root, 'extLst'), 'ext').map((e) => child(e, 'dataModelExt')?.attrs.relId).find((x) => x);
    const target = part.rels.get(relId ?? '')?.target;
    return target ? this.part(target) : null;
  }

  private async table(node: XmlNode, tbl: XmlNode | null, box: { x: number; y: number; width: number; height: number }, chain: Chain, frame: Frame, out: SlideElement[]): Promise<void> {
    const cols = childrenOf(child(tbl, 'tblGrid'), 'gridCol').map((c) => num(c.attrs.w) ?? 0);
    const rows = childrenOf(tbl, 'tr');
    const heights = rows.map((r) => num(r.attrs.h) ?? 0);
    const [total, tall] = [cols.reduce((a, b) => a + b, 0), heights.reduce((a, b) => a + b, 0)];
    if (!total || !tall) { this.count('table'); return; }
    const [kx, ky] = [box.width / total, box.height / tall];
    const at = (list: number[], n: number) => list.slice(0, n).reduce((a, b) => a + b, 0);
    const look = await this.tableLook(tbl, chain);
    const fills: SlideElement[] = [];
    const texts: SlideElement[] = [];
    rows.forEach((row, r) => childrenOf(row, 'tc').forEach((cell, c) => {
      // The other cells of a merged one are still in the file, marked as covered.
      if (cell.attrs.hMerge === '1' || cell.attrs.vMerge === '1') return;
      const [colSpan, rowSpan] = [num(cell.attrs.gridSpan) ?? 1, num(cell.attrs.rowSpan) ?? 1];
      const [x, y] = [box.x + at(cols, c) * kx, box.y + at(heights, r) * ky];
      const [width, height] = [Math.max(1, at(cols.slice(c), colSpan) * kx), Math.max(1, at(heights.slice(r), rowSpan) * ky)];
      const pr = child(cell, 'tcPr');
      const usual = look(r);
      const fill = child(pr, 'noFill') ? null : this.color(child(pr, 'solidFill'), chain) ?? usual.fill;
      const base = { rotation: 0, opacity: 1, role: 'content' as const };
      if (fill) fills.push({ type: 'shape', id: uid(), ...base, x, y, width, height, shape: 'rect', fill, stroke: usual.line, strokeWidth: 2, radius: 0 });
      const text = paragraphs(child(cell, 'txBody')).join('\n').trim();
      if (!text) return;
      const style = this.style(cell, [], null, false, chain);
      const own = childrenOf(child(cell, 'txBody'), 'p').some((p) => childrenOf(p, 'r').some((run) => child(run, 'rPr', 'solidFill')));
      const [mx, my] = [(num(pr?.attrs.marL) ?? 91440) * this.scale, (num(pr?.attrs.marT) ?? 45720) * this.scale];
      texts.push({
        type: 'text', id: uid(), ...base, role: 'body', x: x + mx, y: y + my, width: Math.max(1, width - 2 * mx), height: Math.max(1, height - 2 * my), text: text.slice(0, 20000),
        style: { ...style, color: own ? style.color : usual.text ?? style.color, bold: style.bold || usual.bold, vAlign: pr?.attrs.anchor === 'ctr' ? 'middle' : pr?.attrs.anchor === 'b' ? 'bottom' : 'top' },
      });
    }));
    // A slide holds 200 objects. In a large table neighbours of one colour share a rectangle.
    this.add(out, node, frame, [...(fills.length + texts.length > 150 ? joined(fills) : fills), ...texts]);
  }

  /** The table style: from the file when it is there, otherwise PowerPoint's usual one. */
  private async tableLook(tbl: XmlNode | null, chain: Chain): Promise<(row: number) => { fill: string | null; text: string | null; bold: boolean; line: string }> {
    const pr = child(tbl, 'tblPr');
    const id = textOf(child(pr, 'tableStyleId')).trim();
    const on = (name: string) => pr?.attrs[name] === '1' || pr?.attrs[name] === 'true';
    const saved = childrenOf((await this.part('ppt/tableStyles.xml'))?.root).find((s) => s.attrs.styleId === id);
    const [light, dark] = [chain.colors.get('bg1') ?? '#FFFFFF', chain.colors.get('tx1') ?? BLACK];
    const accent = chain.colors.get(TABLE_ACCENTS[id] ?? '');
    const usual = accent ? { head: accent, odd: mix(accent, 0.6), even: mix(accent, 0.8) } : null;
    const fromFile = (name: string) => {
      const p = child(saved, name);
      const text = child(p, 'tcTxStyle');
      return p ? { fill: this.color(child(p, 'tcStyle', 'fill', 'solidFill'), chain), text: this.color(text, chain) ?? this.color(child(text, 'fontRef'), chain), bold: text?.attrs.b === 'on' } : null;
    };
    const [whole, band, first] = [fromFile('wholeTbl'), fromFile('band1H'), fromFile('firstRow')];
    return (row) => {
      const head = row === 0 && on('firstRow');
      const odd = on('bandRow') && (row - (on('firstRow') ? 1 : 0)) % 2 === 0;
      const kept = head ? first : odd ? band : null;
      const fill = kept?.fill ?? whole?.fill ?? (usual ? (head ? usual.head : odd ? usual.odd : usual.even) : null);
      return { fill, text: kept?.text ?? whole?.text ?? (usual ? (head ? light : dark) : null), bold: head && (kept?.bold ?? !!usual), line: light };
    };
  }

  private async importSvg(svg: string): Promise<string | null> {
    if (!this.media) return null;
    const file = join(this.tempDir, uid());
    await writeFile(file, svg);
    const id = (await this.media.import([{ path: file, name: `${t('Pie chart')}.svg`, category: 'presentation' }], { quiet: true })).imported[0]?.id ?? null;
    if (id) this.options.onMedia?.(id);
    return id;
  }

  private async importPicture(target: string): Promise<string | null> {
    const known = this.pictures.get(target);
    if (known !== undefined) return known;
    let id: string | null = null;
    if (this.media && this.zip.size(target) !== null) {
      const file = join(this.tempDir, uid());
      await writeFile(file, await this.zip.read(target, MAX_PICTURE));
      const result = await this.media.import([{ path: file, name: posix.basename(target), category: 'presentation' }], { quiet: true });
      id = result.imported[0]?.id ?? null;
      if (id) this.options.onMedia?.(id);
    }
    this.pictures.set(target, id);
    return id;
  }
}

/** One text per paragraph, empty ones included, so animations can count them. */
function paragraphs(body: XmlNode | null): string[] {
  return childrenOf(body, 'p').map((p) => childrenOf(p).map((n) => (n.name === 'br' ? '\n' : n.name === 'r' || n.name === 'fld' ? textOf(child(n, 't')) : '')).join(''));
}

/** "1–3, 7" */
export function ranges(numbers: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    const from = numbers[i]!;
    while (numbers[i + 1] === numbers[i]! + 1) i++;
    out.push(from === numbers[i] ? `${from}` : `${from}–${numbers[i]}`);
  }
  return out.join(', ');
}

/** Entrance effects by the click that starts them, and the number of effects of other kinds. */
export function readTiming(timing: XmlNode | null): { effects: Effect[]; others: number } {
  const effects: Effect[] = [];
  let others = 0;
  const sequences = childrenOf(child(timing, 'tnLst', 'par', 'cTn', 'childTnLst'), 'seq');
  const main = sequences.find((s) => child(s, 'cTn')?.attrs.nodeType === 'mainSeq') ?? null;
  const find = (n: XmlNode, name: string): XmlNode | null => { for (const c of childrenOf(n)) { const hit = c.name === name ? c : find(c, name); if (hit) return hit; } return null; };
  let click = 0;
  for (const step of childrenOf(child(main, 'cTn', 'childTnLst'), 'par')) {
    let counted = false;
    const walk = (n: XmlNode): void => {
      const kind = n.name === 'cTn' ? n.attrs.presetClass : undefined;
      if (!kind) { for (const c of childrenOf(n)) walk(c); return; }
      if (n.attrs.nodeType === 'clickEffect' && !counted) { counted = true; click++; }
      const target = find(n, 'spTgt');
      if (kind !== 'entr' || !target?.attrs.spid) { others++; return; }
      const range = child(target, 'txEl', 'pRg')?.attrs;
      effects.push({ click, spid: target.attrs.spid, paragraphs: range ? [Number(range.st), Number(range.end)] : null });
    };
    walk(step);
  }
  // What starts when a certain object is clicked has no order of its own.
  others += sequences.filter((s) => s !== main).length;
  return { effects, others };
}

function joined(cells: SlideElement[]): SlideElement[] {
  const out: SlideElement[] = [];
  for (const c of cells) {
    const last = out.at(-1);
    if (last?.type === 'shape' && c.type === 'shape' && last.fill === c.fill && last.y === c.y && last.height === c.height && Math.abs(last.x + last.width - c.x) < 1) last.width += c.width;
    else out.push(c);
  }
  return out;
}
