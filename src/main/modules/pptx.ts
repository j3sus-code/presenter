import { writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { baseTextStyle, uid, type Background, type Presentation, type Slide, type SlideElement, type TextStyle } from '../../shared/model';
import { UserError } from '../core/errors';
import { child, childrenOf, parseXml, textOf, type XmlNode } from '../core/xml';
import { ZipReader } from '../core/zip';
import type { Media } from './media';
import { blankPresentation } from './presentations';
import { t, tn } from '../../shared/i18n';

const MAX_XML = 32 * 1024 * 1024;
const MAX_PICTURE = 200 * 1024 * 1024;
const LATIN_FONTS: Record<string, string> = { 'times new roman': 'Source Serif 4', georgia: 'Source Serif 4', cambria: 'Source Serif 4', garamond: 'Lora', impact: 'Oswald' };

interface Part { root: XmlNode; rels: Map<string, { target: string; type: string }>; path: string }
/** Maps a group's own coordinates to the slide's. */
interface Frame { sx: number; sy: number; dx: number; dy: number }
interface Chain { slide: Part; layout: Part | null; master: Part | null; colors: Map<string, string> }

/** What Chancel leaves out, for the report after an import. */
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

/** Reads text boxes, pictures, simple shapes, plain backgrounds and notes. Everything else is counted and reported. */
export async function importPptx(file: string, name: string, media: Media, tempDir: string): Promise<{ presentation: Presentation; warnings: string[] }> {
  const zip = await ZipReader.open(file);
  try { return await new PptxReader(zip, media, tempDir).read(name); } finally { zip.close(); }
}

class PptxReader {
  private readonly dropped = new Map<LeftOut, number>();
  private readonly pictures = new Map<string, string | null>();
  private readonly parts = new Map<string, Part | null>();
  private readonly warnings: string[] = [];
  private scale = 1;

  constructor(private readonly zip: ZipReader, private readonly media: Media, private readonly tempDir: string) {}

  async read(name: string): Promise<{ presentation: Presentation; warnings: string[] }> {
    const pres = await this.part('ppt/presentation.xml');
    if (!pres) throw new UserError(t('This is not a PowerPoint presentation (.pptx). Older .ppt files must be saved as .pptx first.'));
    const size = child(pres.root, 'sldSz');
    const [cx, cy] = [num(size?.attrs.cx) ?? 12192000, num(size?.attrs.cy) ?? 6858000];
    if (cx <= 0 || cy <= 0) throw new UserError(t('This PowerPoint file has an invalid slide size.'));
    const wide = cx / cy >= 16 / 9 - 0.01;
    const width = clamp(Math.round(wide ? 1920 : (1080 * cx) / cy), 320, 7680);
    const height = clamp(Math.round(wide ? (1920 * cy) / cx : 1080), 240, 4320);
    this.scale = width / cx;
    const slides: Slide[] = [];
    for (const ref of childrenOf(child(pres.root, 'sldIdLst'), 'sldId')) {
      const target = pres.rels.get(ref.attrs['r:id'] ?? '')?.target;
      const part = target ? await this.part(target) : null;
      if (!part) { this.count('slide'); continue; }
      slides.push(await this.slide(part, slides.length + 1, part.root.attrs.show === '0'));
      if (slides.length >= 2000) { this.warnings.push(t('Only the first {n} slides were imported.', { n: 2000 })); break; }
    }
    if (!slides.length) throw new UserError(t('No slides were found in this PowerPoint file.'));
    const list = [...this.dropped].map(([what, n]) => LEFT_OUT[what](n));
    if (list.length) this.warnings.unshift(t('Not imported: {list}.', { list: list.join(', ') }));
    return { presentation: blankPresentation({ name: name.trim().slice(0, 200) || t('Imported presentation'), kind: 'general', width, height, slides }), warnings: this.warnings };
  }

  private count(what: LeftOut): void { this.dropped.set(what, (this.dropped.get(what) ?? 0) + 1); }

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

  private async slide(part: Part, number: number, hidden: boolean): Promise<Slide> {
    const layout = await this.related(part, 'slideLayout');
    const master = await this.related(layout, 'slideMaster');
    const chain: Chain = { slide: part, layout, master, colors: await this.colors(master) };
    const elements: SlideElement[] = [];
    await this.shapes(child(part.root, 'cSld', 'spTree'), part, chain, { sx: 1, sy: 1, dx: 0, dy: 0 }, elements);
    if (child(part.root, 'timing')) this.count('animation');
    if (child(part.root, 'transition') ?? childrenOf(part.root, 'AlternateContent').find((a) => child(a, 'Choice', 'transition'))) this.count('transition');
    const title = elements.find((e) => e.type === 'text' && e.role === 'title');
    const label = title?.type === 'text' ? title.text.replace(/\s+/g, ' ').trim() : '';
    const notes = await this.related(part, 'notesSlide');
    if (elements.length > 200) this.warnings.push(t('Slide {n} has more than 200 objects; the rest were left out.', { n: number }));
    if (hidden) this.warnings.push(t('Slide {n} was hidden in PowerPoint and is now visible.', { n: number }));
    return {
      id: uid(), label: (label || t('Slide {n}', { n: number })).slice(0, 200), background: this.background(chain), elements: elements.slice(0, 200), transition: { type: 'cut', durationMs: 0 }, autoAdvanceSec: null,
      notes: childrenOf(child(notes?.root, 'cSld', 'spTree'), 'sp').filter((s) => child(s, 'nvSpPr', 'nvPr', 'ph')?.attrs.type === 'body').map((s) => paragraphs(child(s, 'txBody'))).join('\n').slice(0, 20000),
    };
  }

  /* ---------- Colours and backgrounds ---------- */

  private async colors(master: Part | null): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const theme = await this.related(master, 'theme');
    for (const c of childrenOf(child(theme?.root, 'themeElements', 'clrScheme'))) {
      const v = childrenOf(c)[0];
      const hex = v?.name === 'srgbClr' ? v.attrs.val : v?.attrs.lastClr;
      if (hex && /^[0-9a-f]{6}$/i.test(hex)) out.set(c.name, `#${hex.toUpperCase()}`);
    }
    const map = child(master?.root, 'clrMap')?.attrs ?? { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
    for (const [alias, name] of Object.entries(map)) { const c = out.get(name); if (c && !out.has(alias)) out.set(alias, c); }
    return out;
  }

  private color(fill: XmlNode | null, chain: Chain): string | null {
    const c = childrenOf(fill)[0];
    if (!c) return null;
    let hex = c.name === 'srgbClr' ? `#${c.attrs.val}` : c.name === 'schemeClr' ? chain.colors.get(c.attrs.val ?? '') : c.name === 'sysClr' ? `#${c.attrs.lastClr}` : undefined;
    if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
    const mod = num(child(c, 'lumMod')?.attrs.val);
    const off = num(child(c, 'lumOff')?.attrs.val) ?? 0;
    // Close to Office's tint maths without a full HSL conversion.
    if (mod !== null) hex = `#${[1, 3, 5].map((i) => Math.round(clamp(parseInt(hex!.slice(i, i + 2), 16) * (mod / 100000) + 255 * (off / 100000), 0, 255)).toString(16).padStart(2, '0')).join('')}`;
    const alpha = num(child(c, 'alpha')?.attrs.val);
    return hex.toUpperCase() + (alpha === null || alpha >= 100000 ? '' : Math.round((alpha / 100000) * 255).toString(16).padStart(2, '0').toUpperCase());
  }

  private background(chain: Chain): Background {
    for (const p of [chain.slide, chain.layout, chain.master]) {
      const bg = child(p?.root, 'cSld', 'bg');
      if (!bg) continue;
      const solid = this.color(child(bg, 'bgPr', 'solidFill'), chain) ?? this.color(child(bg, 'bgRef'), chain);
      if (solid) return { type: 'solid', color: solid.slice(0, 7) };
      this.count('background');
      break;
    }
    return { type: 'solid', color: chain.colors.get('bg1') ?? '#FFFFFF' };
  }

  /* ---------- Shapes ---------- */

  private async shapes(tree: XmlNode | null, part: Part, chain: Chain, frame: Frame, out: SlideElement[]): Promise<void> {
    for (const node of childrenOf(tree)) {
      switch (node.name) {
        case 'sp': this.shape(node, chain, frame, out); break;
        case 'pic': await this.picture(node, part, frame, out); break;
        case 'grpSp': {
          const x = child(node, 'grpSpPr', 'xfrm');
          const [off, ext, chOff, chExt] = ['off', 'ext', 'chOff', 'chExt'].map((n) => child(x, n)?.attrs ?? {});
          const sx = (num(ext!.cx) ?? 1) / (num(chExt!.cx) || num(ext!.cx) || 1);
          const sy = (num(ext!.cy) ?? 1) / (num(chExt!.cy) || num(ext!.cy) || 1);
          const inner = { sx: frame.sx * sx, sy: frame.sy * sy, dx: frame.dx + frame.sx * ((num(off!.x) ?? 0) - (num(chOff!.x) ?? 0) * sx), dy: frame.dy + frame.sy * ((num(off!.y) ?? 0) - (num(chOff!.y) ?? 0) * sy) };
          await this.shapes(node, part, chain, x ? inner : frame, out);
          break;
        }
        case 'graphicFrame': {
          const uri = child(node, 'graphic', 'graphicData')?.attrs.uri ?? '';
          this.count(uri.endsWith('/table') ? 'table' : uri.endsWith('/chart') ? 'chart' : uri.endsWith('/diagram') ? 'diagram' : 'object');
          break;
        }
        case 'cxnSp': this.count('line'); break;
        case 'AlternateContent': await this.shapes(child(node, 'Fallback'), part, chain, frame, out); break;
      }
    }
  }

  private box(xfrm: XmlNode | null, f: Frame) {
    const [off, ext] = [child(xfrm, 'off')?.attrs, child(xfrm, 'ext')?.attrs];
    if (!off || !ext) return null;
    const s = this.scale;
    return {
      x: clamp(((num(off.x) ?? 0) * f.sx + f.dx) * s, -8000, 8000), y: clamp(((num(off.y) ?? 0) * f.sy + f.dy) * s, -8000, 8000),
      width: clamp((num(ext.cx) ?? 0) * f.sx * s, 1, 16000), height: clamp((num(ext.cy) ?? 0) * f.sy * s, 1, 16000), rotation: ((num(xfrm!.attrs.rot) ?? 0) / 60000) % 360,
    };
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
    const box = own ?? bases.map((b) => this.box(child(b, 'spPr', 'xfrm'), { sx: 1, sy: 1, dx: 0, dy: 0 })).find((b) => b) ?? null;
    const text = paragraphs(child(node, 'txBody'));
    const geometry = child(node, 'spPr', 'prstGeom')?.attrs.prst;
    const fill = this.color(child(node, 'spPr', 'solidFill'), chain);
    if (!box) { if (text) this.count('text'); return; }
    if (fill && /^(rect|roundRect|ellipse)$/.test(geometry ?? 'rect') && !child(node, 'spPr', 'custGeom')) {
      out.push({ type: 'shape', id: uid(), ...box, opacity: 1, role: 'content', shape: geometry === 'ellipse' ? 'ellipse' : 'rect', fill, stroke: '#000000', strokeWidth: 0, radius: geometry === 'roundRect' ? Math.min(1000, Math.min(box.width, box.height) * 0.167) : 0 });
    } else if (!ph && !text && !child(node, 'nvSpPr', 'cNvSpPr')?.attrs.txBox) this.count('shape');
    if (!text) return;
    const title = /^(ctrT|t)itle$/.test(ph?.attrs.type ?? '');
    out.push({ type: 'text', id: uid(), ...box, opacity: 1, role: title ? 'title' : 'body', text: text.slice(0, 20000), style: this.style(node, bases, ph, title, chain) });
  }

  /** One style per box: that of its first words. */
  private style(node: XmlNode, bases: XmlNode[], ph: XmlNode | null, title: boolean, chain: Chain): TextStyle {
    const body = child(node, 'txBody');
    const first = childrenOf(body, 'p').find((p) => childrenOf(p, 'r').some((r) => textOf(child(r, 't')).trim())) ?? null;
    const level = `lvl${(num(child(first, 'pPr')?.attrs.lvl) ?? 0) + 1}pPr`;
    const masterStyle = child(chain.master?.root, 'txStyles', title ? 'titleStyle' : ph ? 'bodyStyle' : 'otherStyle', level);
    const lists = [child(body, 'lstStyle', level), ...bases.map((b) => child(b, 'txBody', 'lstStyle', level)), masterStyle];
    const runs = [child(childrenOf(first, 'r').find((r) => textOf(child(r, 't')).trim()), 'rPr'), child(first, 'pPr', 'defRPr'), ...lists.map((l) => child(l, 'defRPr'))];
    const pick = <T>(list: (XmlNode | null)[], read: (n: XmlNode) => T | null | undefined): T | null => { for (const n of list) { const v = n && read(n); if (v !== null && v !== undefined) return v; } return null; };
    const flag = (key: string) => { const v = pick(runs, (n) => n.attrs[key]); return v === '1' || v === 'true'; };
    const shrink = (num(child(body, 'bodyPr', 'normAutofit')?.attrs.fontScale) ?? 100000) / 100000;
    const points = (pick(runs, (n) => num(n.attrs.sz)) ?? (title ? 4400 : ph ? 2800 : 1800)) / 100;
    const align = pick([child(first, 'pPr'), ...lists], (n) => n.attrs.algn);
    const anchor = pick([child(body, 'bodyPr'), ...bases.map((b) => child(b, 'txBody', 'bodyPr'))], (n) => n.attrs.anchor);
    const font = (pick(runs, (n) => child(n, 'latin')?.attrs.typeface) ?? '').toLowerCase();
    return {
      ...structuredClone(baseTextStyle), fontFamily: LATIN_FONTS[font] ?? 'Noto Sans', fontSize: clamp(Math.round(points * 12700 * this.scale * shrink), 8, 400), bold: flag('b'), italic: flag('i'),
      underline: !/^(none)?$/.test(pick(runs, (n) => n.attrs.u) ?? ''), uppercase: pick(runs, (n) => n.attrs.cap) === 'all',
      color: pick(runs, (n) => this.color(child(n, 'solidFill'), chain)) ?? chain.colors.get('tx1') ?? '#000000',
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
    out.push({ type: 'image', id: uid(), ...box, opacity: 1, role: 'content', mediaId, fit: crop && Object.keys(crop.attrs).length ? 'cover' : 'fill', radius: 0 });
  }

  private async importPicture(target: string): Promise<string | null> {
    const known = this.pictures.get(target);
    if (known !== undefined) return known;
    let id: string | null = null;
    if (this.zip.size(target) !== null) {
      const file = join(this.tempDir, uid());
      await writeFile(file, await this.zip.read(target, MAX_PICTURE));
      const result = await this.media.import([{ path: file, name: posix.basename(target), category: 'presentation' }]);
      id = result.imported[0]?.id ?? null;
    }
    this.pictures.set(target, id);
    return id;
  }
}

function paragraphs(body: XmlNode | null): string {
  return childrenOf(body, 'p').map((p) => childrenOf(p).map((n) => (n.name === 'br' ? '\n' : n.name === 'r' || n.name === 'fld' ? textOf(child(n, 't')) : '')).join('')).join('\n').trim();
}
