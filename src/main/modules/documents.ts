import { open, stat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { EventPayloads, ImportSummary, OpenedDocument } from '../../shared/contract';
import { t, tn } from '../../shared/i18n';
import { DEFAULT_STAGE, uid, type Presentation, type Slide } from '../../shared/model';
import { UserError } from '../core/errors';
import type { DataPaths } from '../core/paths';
import type { Archive } from './archive';
import type { Media } from './media';
import { convertToPdf, findOffice, type OfficeInstall } from './office';
import { PdfStalled, type PdfHost } from './pdf';
import { importPptx, inspectPptx, ranges, type DeckInfo } from './pptx';
import { blankPresentation, type Presentations } from './presentations';

const TICKET_MS = 30 * 60_000;
const MAX_BYTES = 500 * 1024 * 1024;
const MAX_PAGES = 500;
const MAX_SIDE = 2560;

interface Ticket { path: string; type: OpenedDocument['type']; expires: number }
export interface DocumentDeps {
  archive: Archive; media: Media; presentations: Presentations; paths: DataPaths; pdf: PdfHost;
  /** Remembers, beyond a crash, which pictures belong to an import that is not finished. */
  unfinished: { read(): string[]; write(ids: string[]): void };
  atomically<T>(work: () => T): T;
  progress(p: EventPayloads['documents.progress']): void;
  office?: () => OfficeInstall | null; clock?: () => number;
}
export type ImportOptions = { ticket: string; mode: 'pictures' | 'editable'; pages: string | null; steps: boolean };

/** "1-5, 8" as page numbers in ascending order, each once. */
export function parsePages(text: string, count: number | null): number[] {
  const out = new Set<number>();
  for (const part of text.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?$/.exec(part);
    const [from, to] = [Number(m?.[1]), Number(m?.[2] ?? m?.[1])];
    if (!m || from < 1 || to < from) throw new UserError(t('Write the pages like this: 1-5, 8.'));
    if (count !== null && to > count) throw new UserError(tn(count, 'This document has only {n} page.', 'This document has only {n} pages.'));
    if (to - from >= 20_000) throw new UserError(t('Write the pages like this: 1-5, 8.'));
    for (let n = from; n <= to; n++) out.add(n);
  }
  if (!out.size) throw new UserError(t('Write the pages like this: 1-5, 8.'));
  return [...out].sort((a, b) => a - b);
}

/** Opening a presentation file made elsewhere. The interface only ever sees a ticket, never a path. */
export class Documents {
  private readonly tickets = new Map<string, Ticket>();
  private running: { ticket: string; stop: AbortController } | null = null;

  constructor(private readonly d: DocumentDeps) {}

  async open(path: string): Promise<OpenedDocument> {
    const type = await typeOf(path);
    const fileName = basename(path);
    let pages: number | null = null;
    if (type === 'pptx') pages = (await inspectPptx(path)).slides.length;
    // Drawing the page count also finds out now, not later, that a file is damaged or locked.
    if (type === 'pdf') pages = this.running ? null : await this.countPages(path);
    const now = this.now();
    for (const [id, x] of this.tickets) if (x.expires < now) this.tickets.delete(id);
    const ticket = uid();
    this.tickets.set(ticket, { path, type, expires: now + TICKET_MS });
    return { ticket, fileName, type, pages, exactWith: type === 'pptx' ? (this.office()?.kind ?? null) : null };
  }

  async import(o: ImportOptions): Promise<ImportSummary> {
    const file = this.tickets.get(o.ticket);
    if (!file || file.expires < this.now()) throw new UserError(t('This document was opened too long ago. Open it again.'));
    if (file.type === 'pdf' && o.mode === 'editable') throw new UserError(t('A PDF can only be imported as pictures.'));
    if (this.running) throw new UserError(t('Another document is still being imported. Wait for it to finish or cancel it.'));
    // Checked before the ticket is spent, so a typing mistake does not mean choosing the file again.
    if (o.pages !== null && file.type !== 'chancel') parsePages(o.pages, null);
    this.tickets.delete(o.ticket);
    if (file.type === 'chancel') return this.d.archive.import(file.path, 'presentation');

    const stop = new AbortController();
    this.running = { ticket: o.ticket, stop };
    const dir = join(this.d.paths.temp, `document-${uid()}`);
    this.before = new Set(this.d.media.list().map((m) => m.id));
    try {
      await mkdir(dir, { recursive: true });
      return o.mode === 'editable' ? await this.editable(file.path, o, dir, stop.signal) : await this.pictures(file, o, dir, stop.signal);
    } catch (e) {
      // Cancelling does not wait for the page of the moment, whose picture may only now be arriving.
      await this.storing.catch(() => undefined);
      // Pictures already in the library before stay; what this import added goes.
      await this.undo();
      if (stop.signal.aborted) throw new UserError(t('The import was cancelled.'));
      throw e;
    } finally {
      this.made.clear();
      if (!this.closed) this.d.unfinished.write([]);
      this.running = null;
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    }
  }
  /** Media this import used, and what the library held before it. */
  private readonly made = new Set<string>();
  private before = new Set<string>();
  private storing: Promise<unknown> = Promise.resolve();
  private closed = false;
  private get added(): string[] { return [...this.made].filter((id) => !this.before.has(id)); }
  private async undo(): Promise<void> { if (!this.closed) for (const id of this.added) await this.d.media.remove(id); }
  private uses(id: string): void {
    this.made.add(id);
    if (!this.closed && !this.before.has(id)) this.d.unfinished.write(this.added);
  }

  /** At the start: an import that was cut off leaves no pictures behind. */
  tidy(): void {
    const ids = this.d.unfinished.read();
    for (const id of ids) this.d.media.removeNow(id);
    if (ids.length) this.d.unfinished.write([]);
  }

  cancel(ticket: string): void {
    this.tickets.delete(ticket);
    if (this.running?.ticket === ticket) this.running.stop.abort(new Error('cancelled'));
  }
  /** The app is closing: the library is still open now, but not a moment later. */
  stop(): void {
    if (!this.running) return;
    for (const id of this.added) this.d.media.removeNow(id);
    this.d.unfinished.write([]);
    this.closed = true;
    this.running.stop.abort(new Error('closing'));
    this.d.pdf.close();
  }

  private now(): number { return this.d.clock?.() ?? Date.now(); }
  private office(): OfficeInstall | null { return (this.d.office ?? findOffice)(); }

  private async editable(path: string, o: ImportOptions, dir: string, signal: AbortSignal): Promise<ImportSummary> {
    const count = (await inspectPptx(path)).slides.length;
    const { presentation, warnings, notes } = await importPptx(path, titleOf(path), this.d.media, dir, {
      pages: o.pages === null ? null : new Set(parsePages(o.pages, count)), steps: o.steps, signal, onMedia: (id) => this.uses(id),
      onSlide: (done, total) => this.d.progress({ ticket: o.ticket, done, total }),
    });
    signal.throwIfAborted();
    const saved = this.finish(presentation);
    return { imported: 1, names: [saved.name], ids: [saved.id], warnings, notes };
  }

  private async pictures(file: Ticket, o: ImportOptions, dir: string, signal: AbortSignal): Promise<ImportSummary> {
    const warnings: string[] = [];
    const notes: string[] = [];
    let pdf = file.path;
    let deck: DeckInfo | null = null;
    if (file.type === 'pptx') {
      const office = this.office();
      if (!office) throw new UserError(t('This needs PowerPoint or LibreOffice on this computer. LibreOffice is free. You can also import the slides as editable ones.'));
      deck = await inspectPptx(file.path);
      if (o.pages !== null) parsePages(o.pages, deck.slides.length);
      this.d.progress({ ticket: o.ticket, done: 0, total: 0 });
      pdf = await convertToPdf(office, file.path, dir, signal);
    }
    const count = await this.countPages(pdf, signal);
    /** Slide number of each page. Hidden slides are usually not in the PDF. */
    const shown = deck?.slides.map((s, i) => ({ ...s, number: i + 1 })) ?? null;
    const map = !shown ? null : shown.length === count ? shown : shown.filter((s) => !s.hidden).length === count ? shown.filter((s) => !s.hidden) : null;
    if (shown && !map) warnings.push(t('The notes could not be matched to the slides and were left out.'));
    if (map && map.length < shown!.length) { const hidden = shown!.filter((s) => s.hidden).map((s) => s.number); notes.push(tn(hidden.length, 'Slide {slides} is hidden in PowerPoint and was left out.', 'Slides {slides} are hidden in PowerPoint and were left out.', { slides: ranges(hidden) })); }
    let pages = Array.from({ length: count }, (_, i) => i + 1);
    if (o.pages !== null) {
      const wanted = new Set(parsePages(o.pages, deck ? deck.slides.length : count));
      pages = pages.filter((p) => wanted.has(map ? map[p - 1]!.number : p));
    }
    if (!pages.length) throw new UserError(t('None of the chosen pages can be imported.'));
    if (pages.length > MAX_PAGES) throw new UserError(t('This document has more than {n} pages. Choose some of them.', { n: MAX_PAGES }));

    const slides = new Map<number, Slide>();
    this.d.progress({ ticket: o.ticket, done: 0, total: pages.length });
    const store: Parameters<PdfHost['run']>[1] = async (p) => {
      const slide = map?.[p.page - 1];
      const number = slide?.number ?? p.page;
      const picture = join(dir, `${uid()}.${p.type === 'png' ? 'png' : 'jpg'}`);
      await writeFile(picture, p.image);
      const name = `${titleOf(file.path)} ${String(number).padStart(String(count).length, '0')}`;
      const { imported, failed } = await this.d.media.import([{ path: picture, name: `${name}.${p.type}`, category: 'presentation' }], { quiet: true });
      await rm(picture, { force: true });
      if (!imported[0]) throw new UserError(failed[0]?.reason ?? t('The pictures could not be stored.'));
      this.uses(imported[0].id);
      signal.throwIfAborted();
      slides.set(p.page, {
        id: uid(), label: slide?.title || firstLine(p.text) || (deck ? t('Slide {n}', { n: number }) : t('Page {n}', { n: number })), background: { type: 'solid', color: '#000000' }, transition: { type: 'cut', durationMs: 0 }, autoAdvanceSec: null, notes: slide?.notes || p.text,
        elements: [{ type: 'image', id: uid(), x: 0, y: 0, ...DEFAULT_STAGE, rotation: 0, opacity: 1, role: 'content', mediaId: imported[0].id, fit: 'contain', radius: 0 }],
      });
      this.d.progress({ ticket: o.ticket, done: slides.size, total: pages.length });
    };
    const done = await this.draw(pdf, pages, signal, (p) => { const work = store(p); this.storing = work.catch(() => undefined); return work; });
    if (done.failed.length) warnings.push(tn(done.failed.length, 'Page {pages} could not be drawn and was left out.', 'Pages {pages} could not be drawn and were left out.', { pages: ranges(done.failed) }));
    if (!slides.size) throw new UserError(t('This document is damaged: none of its pages could be drawn.'));
    signal.throwIfAborted();
    const ordered = [...slides].sort(([a], [b]) => a - b).map(([, s]) => s);
    const saved = this.finish(blankPresentation({ name: titleOf(file.path), kind: 'general', ...DEFAULT_STAGE, slides: ordered }), () => this.collect(titleOf(file.path), [...this.made]));
    return { imported: 1, names: [saved.name], ids: [saved.id], warnings, notes };
  }

  /** From one moment to the next the pictures belong to a presentation instead of to an unfinished import. */
  private finish(p: Presentation, also: () => void = () => undefined): Presentation {
    return this.d.atomically(() => { const saved = this.d.presentations.save(p); also(); this.d.unfinished.write([]); return saved; });
  }

  /** The pictures stay together in the media library. */
  private collect(name: string, ids: string[]): void {
    const { media } = this.d;
    const same = media.collections().find((c) => c.name.toLowerCase() === name.toLowerCase());
    const { id } = same ?? media.saveCollection({ id: null, name: name.slice(0, 100) });
    for (const m of ids) media.update(m, { collectionIds: [...new Set([...(media.find(m)?.collectionIds ?? []), id])] });
  }

  private async countPages(path: string, signal?: AbortSignal): Promise<number> {
    const { count } = await this.draw(path, null, signal ?? AbortSignal.timeout(60_000), async () => undefined);
    return count;
  }

  private async draw(path: string, pages: number[] | null, signal: AbortSignal, onPage: Parameters<PdfHost['run']>[1]): Promise<{ count: number; failed: number[] }> {
    try {
      const done = await this.d.pdf.run({ data: new Uint8Array(await readFile(path)), pages, maxSide: MAX_SIDE }, onPage, signal);
      if (done.problem === 'password') throw new UserError(t('This PDF is protected by a password. Save a copy without the password and import that.'));
      if (done.problem === 'damaged' || !done.count) throw new UserError(t('This PDF is damaged or is not really a PDF.'));
      return done;
    } catch (e) {
      if (e instanceof PdfStalled || (e instanceof DOMException && e.name === 'TimeoutError')) throw new UserError(t('This PDF could not be drawn: the program for it stopped responding.'));
      throw e;
    }
  }
}

/** The first words of a page, to tell pages apart in a list. */
export function firstLine(text: string, max = 60): string {
  const line = text.split('\n').map((l) => l.replace(/^[\s•·▪–—*-]+/, '').trim()).find((l) => /\p{L}/u.test(l)) ?? '';
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : undefined).trimEnd()}…`;
}

const titleOf = (path: string): string => basename(path, extname(path)).trim().slice(0, 200) || t('Imported presentation');

/** By what is in the file; the name only decides between the two kinds of zip. */
async function typeOf(path: string): Promise<OpenedDocument['type']> {
  const info = await stat(path);
  if (!info.isFile() || !info.size) throw new UserError(t('The file is empty.'));
  if (info.size > MAX_BYTES) throw new UserError(t('This document is larger than {n} MB.', { n: MAX_BYTES / 1024 / 1024 }));
  const file = await open(path, 'r');
  let head: Buffer;
  try { head = (await file.read(Buffer.alloc(1024), 0, 1024, 0)).buffer; } finally { await file.close(); }
  if (head.includes('%PDF-')) return 'pdf';
  const zip = head.subarray(0, 2).toString('latin1') === 'PK';
  const ext = extname(path).toLowerCase();
  if (ext === '.graceland' || ext === '.chancel') return 'chancel';
  if (zip) return 'pptx';
  // Office files from before 2007, and new ones with a password, share one container.
  if (head.readUInt32BE(0) === 0xd0cf11e0) throw new UserError(t('This is an old .ppt file, or one protected by a password. Open it in PowerPoint and save it as .pptx without a password.'));
  if (ext === '.pdf') throw new UserError(t('This PDF is damaged or is not really a PDF.'));
  throw new UserError(t('This is not a PowerPoint presentation (.pptx). Older .ppt files must be saved as .pptx first.'));
}
