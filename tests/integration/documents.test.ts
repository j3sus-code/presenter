import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PdfHost } from '../../src/main/modules/pdf';
import { PdfStalled } from '../../src/main/modules/pdf';
import { convertToPdf, findOffice, LIBREOFFICE_PROFILE, libreOfficeCommand, POWERPOINT_SCRIPT, powerPointCommand } from '../../src/main/modules/office';
import { firstLine, parsePages } from '../../src/main/modules/documents';
import { axis, drawChart, readChart } from '../../src/main/modules/pptx-chart';
import { parseXml } from '../../src/main/core/xml';
import type { Presentation, SlideElement } from '../../src/shared/model';
import { makeImage, openApp, tempDir, writeText } from './helpers';

const FILES = join(__dirname, 'files');
const office = findOffice();
/** Stands in for the hidden window: any PDF has five pages, all pictures differ. */
function fakePdf(patch: Partial<{ count: number; problem: 'password' | 'damaged'; failOn: number; stallOn: number; onPage: (n: number) => void }> = {}) {
  const jobs: (number[] | null)[] = [];
  const dir = tempDir();
  const host: PdfHost = {
    async run(job, onPage, signal) {
      signal.throwIfAborted(); jobs.push(job.pages);
      if (patch.problem) return { job: '', count: 0, problem: patch.problem, failed: [] };
      for (const page of job.pages ?? []) {
        if (page === patch.stallOn) throw new PdfStalled('stalled');
        if (page === patch.failOn) continue;
        await onPage({ job: '', page, type: 'png', text: `words ${page}`, image: new Uint8Array(readFileSync(makeImage(join(dir, `${jobs.length}-${page}.png`), `${60 + page * 2}x40`))) });
        patch.onPage?.(page); signal.throwIfAborted();
      }
      return { job: '', count: patch.count ?? 5, problem: null, failed: patch.failOn ? [patch.failOn] : [] };
    },
    close: () => undefined,
  };
  return { host, jobs };
}
const app = (pdf: PdfHost, office: Parameters<typeof openApp>[2] = {}) => openApp(undefined, undefined, { pdf, ...office });

describe('PDF', () => {
  test('pages become full pictures with their words as notes, in a collection of their own', async () => {
    const { host, jobs } = fakePdf(); const a = app(host);
    a.dialogs.open = [join(FILES, 'three-pages.pdf')];
    const doc = (await a.call('documents.open'))!;
    expect(doc).toEqual({ ticket: expect.any(String), fileName: 'three-pages.pdf', type: 'pdf', pages: 5, exactWith: null });
    expect(JSON.stringify(doc)).not.toContain('integration');
    const r = await a.call('documents.import', { ticket: doc.ticket, mode: 'pictures', pages: '4, 1-2', steps: false });
    expect([r.imported, r.names, r.warnings, jobs]).toEqual([1, ['three-pages'], [], [null, null, [1, 2, 4]]]);
    const p = a.core.presentations.get(r.ids[0]!);
    expect(p.slides.map((s) => [s.label, s.notes, s.background])).toEqual([1, 2, 4].map((n) => [`words ${n}`, `words ${n}`, { type: 'solid', color: '#000000' }]));
    expect(p.slides[0]!.elements).toMatchObject([{ type: 'image', x: 0, y: 0, width: 1920, height: 1080, fit: 'contain' }]);
    const collection = a.core.media.collections().find((c) => c.name === 'three-pages')!; expect(collection.count).toBe(3);
    expect(a.core.media.list({ collectionId: collection.id }).every((m) => m.category === 'presentation')).toBe(true);
    expect(a.events.filter(([e]) => e === 'documents.progress').at(-1)![1]).toEqual({ ticket: doc.ticket, done: 3, total: 3 });
    expect(a.events.some(([e]) => e === 'media.importProgress')).toBe(false);
    expect(readdirSync(a.core.paths.temp)).toEqual([]);
    // Used up, whether or not anyone still knows it.
    await expect(a.call('documents.import', { ticket: doc.ticket, mode: 'pictures', pages: null, steps: false })).rejects.toThrow(/too long ago/);
  }, 30_000);
  test('cancelling removes what was made and nothing else', async () => {
    const { host } = fakePdf({ onPage: (n) => { if (n === 3) void a.call('documents.cancel', ticket); } });
    const a = app(host); let ticket = '';
    const mine = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'same.png'), '62x40') }])).imported[0]!;
    a.dialogs.open = [join(FILES, 'three-pages.pdf')]; ticket = (await a.call('documents.open'))!.ticket;
    await expect(a.call('documents.import', { ticket, mode: 'pictures', pages: null, steps: false })).rejects.toThrow('The import was cancelled.');
    expect([a.core.media.list().map((m) => m.id), a.core.presentations.list(), a.core.media.collections(), readdirSync(a.core.paths.temp)]).toEqual([[mine.id], [], [], []]);
  }, 30_000);
  test('protected, damaged, disguised, stalled and partly broken files', async () => {
    const open = async (host: PdfHost, file: string) => { const a = app(host); a.dialogs.open = [file]; return { a, doc: a.call('documents.open') }; };
    await expect((await open(fakePdf({ problem: 'password' }).host, join(FILES, 'encrypted.pdf'))).doc).rejects.toThrow(/protected by a password/);
    await expect((await open(fakePdf({ problem: 'damaged' }).host, join(FILES, 'three-pages.pdf'))).doc).rejects.toThrow(/damaged/);
    await expect((await open(fakePdf().host, writeText(join(tempDir(), 'x.pdf'), 'hello'))).doc).rejects.toThrow(/not really a PDF/);
    await expect((await open(fakePdf().host, writeText(join(tempDir(), 'x.pptx'), '\u00d0\u00cf'))).doc).rejects.toThrow(/not a PowerPoint/);
    const ole = join(tempDir(), 'old.ppt'); writeFileSync(ole, Buffer.from('d0cf11e0a1b11ae1', 'hex')); await expect((await open(fakePdf().host, ole)).doc).rejects.toThrow(/old .ppt file/);
    const stalled = await open(fakePdf({ stallOn: 3 }).host, join(FILES, 'three-pages.pdf'));
    await expect(stalled.a.call('documents.import', { ticket: (await stalled.doc)!.ticket, mode: 'pictures', pages: null, steps: false })).rejects.toThrow(/stopped responding/); expect(stalled.a.core.media.list()).toEqual([]);
    const broken = await open(fakePdf({ failOn: 2 }).host, join(FILES, 'three-pages.pdf'));
    expect(await broken.a.call('documents.import', { ticket: (await broken.doc)!.ticket, mode: 'pictures', pages: null, steps: false })).toMatchObject({ warnings: ['Page 2 could not be drawn and was left out.'] });
  }, 40_000);
  test('cancelling while a page is being stored leaves nothing either', async () => {
    const { host } = fakePdf(); const a = app(host); let ticket = '';
    // As in the real window: the run ends at once, the page of that moment goes on being stored.
    const run = host.run.bind(host);
    host.run = (job, onPage, signal) => (job.pages ? new Promise((_, fail) => { signal.addEventListener('abort', () => fail(new Error('cancelled'))); void run(job, onPage, new AbortController().signal).catch(() => undefined); }) : run(job, onPage, signal));
    const importing = a.core.media.import.bind(a.core.media); let n = 0;
    jest.spyOn(a.core.media, 'import').mockImplementation((files, o) => { if (++n === 2) void a.call('documents.cancel', ticket); return importing(files, o); });
    a.dialogs.open = [join(FILES, 'three-pages.pdf')]; ticket = (await a.call('documents.open'))!.ticket;
    await expect(a.call('documents.import', { ticket, mode: 'pictures', pages: null, steps: false })).rejects.toThrow(/cancelled/);
    expect([a.core.media.list(), readdirSync(a.core.paths.media), readdirSync(a.core.paths.thumbs)]).toEqual([[], [], []]);
  }, 30_000);
  test.each(['closed', 'killed'])('the app is %s during an import: no picture stays, and earlier media do', async (how) => {
    const dir = tempDir(); const { host } = fakePdf({ onPage: (n) => { if (n === 3) reached(); } }); let reached = () => undefined as void;
    const third = new Promise<void>((r) => { reached = r; });
    const a = openApp(dir, undefined, { pdf: host }); const mine = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'mine.png'), '62x40') }])).imported[0]!;
    a.dialogs.open = [join(FILES, 'three-pages.pdf')]; const { ticket } = (await a.call('documents.open'))!;
    const work = a.raw('documents.import', { ticket, mode: 'pictures', pages: null, steps: false }); await third;
    // A kill leaves the disk as it is at that moment.
    const left = join(tempDir(), 'left'); if (how === 'killed') cpSync(dir, left, { recursive: true });
    a.core.shutdown(); await work;
    if (how === 'closed') expect([readdirSync(a.core.paths.media).length, readdirSync(a.core.paths.thumbs).length]).toEqual([1, 1]);
    const b = openApp(how === 'killed' ? left : dir);
    expect([b.core.media.list().map((m) => m.id), readdirSync(b.core.paths.media).length, readdirSync(b.core.paths.thumbs).length, readdirSync(b.core.paths.temp)]).toEqual([[mine.id], 1, 1, []]);
  }, 30_000);
  test('a finished import survives the next start', async () => {
    const dir = tempDir(); const a = openApp(dir, undefined, { pdf: fakePdf().host }); a.dialogs.open = [join(FILES, 'three-pages.pdf')];
    const r = await a.importDocument({ mode: 'pictures' }); a.core.shutdown();
    const b = openApp(dir); expect([b.core.media.list().length, b.core.playlists.presentation(r!.ids[0]!).warnings]).toEqual([5, []]);
  }, 30_000);
  test('a page is named by its first words', () => {
    expect([firstLine('\n • Three points\nFaith'), firstLine('12\n—\n'), firstLine('')]).toEqual(['Three points', '', '']);
    const long = firstLine('word '.repeat(40)); expect(long.length).toBeLessThanOrEqual(60); expect(long).toMatch(/word…$/);
    expect(firstLine('x'.repeat(100))).toHaveLength(60);
  });
  test('a mistake in the pages does not cost the ticket', async () => {
    const a = app(fakePdf().host); a.dialogs.open = [join(FILES, 'three-pages.pdf')]; const { ticket } = (await a.call('documents.open'))!;
    await expect(a.call('documents.import', { ticket, mode: 'pictures', pages: 'one', steps: false })).rejects.toThrow(/like this/);
    await expect(a.call('documents.import', { ticket, mode: 'editable', pages: null, steps: false })).rejects.toThrow(/only be imported as pictures/);
    expect(await a.call('documents.import', { ticket, mode: 'pictures', pages: '5', steps: false })).toMatchObject({ imported: 1 });
  }, 20_000);
  test('page lists', () => {
    expect([parsePages('1-3, 8; 2', 10), parsePages(' 4 – 5 ', null)]).toEqual([[1, 2, 3, 8], [4, 5]]);
    for (const bad of ['', ',', '0', '3-1', 'a', '1-', '-2', '1.5', '1-99999']) expect(() => parsePages(bad, null)).toThrow(/like this/);
    expect(() => parsePages('11', 10)).toThrow('This document has only 10 pages.');
  });
});

describe('PowerPoint and LibreOffice', () => {
  test('are found at their standard places only', () => {
    const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', PATH: 'C:\\evil' };
    const lo = 'C:\\Program Files\\LibreOffice\\program\\soffice.exe'; const pp = 'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\POWERPNT.EXE';
    expect(findOffice('win32', env, (p) => p === lo)).toEqual({ kind: 'libreoffice', path: lo });
    expect(findOffice('win32', env, (p) => p === lo || p === pp)).toEqual({ kind: 'powerpoint', path: pp });
    const asked: string[] = []; expect(findOffice('win32', env, (p) => { asked.push(p); return false; })).toBeNull(); expect(asked.join()).not.toContain('evil');
    expect(findOffice('linux', {}, (p) => p === '/opt/libreoffice24.8/program/soffice', () => ['libreoffice24.8', 'x'])?.path).toBe('/opt/libreoffice24.8/program/soffice');
  });
  test('names of files are data, never part of a script or a shell line', () => {
    const evil = join(tempDir(), "a'; Remove-Item C -Recurse; $(calc) & \"b");
    const p = powerPointCommand(evil, 'C:\\Windows');
    const script = Buffer.from(p.args.at(-1)!, 'base64').toString('utf16le');
    expect(script).toBe(POWERPOINT_SCRIPT);
    expect(JSON.stringify(p.args)).not.toContain('Remove-Item'); expect(p.env.Graceland_SOURCE).toBe(join(evil, 'slides.pptx'));
    expect(p.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(script).toMatch(/AutomationSecurity = 3\s+\$deck = \$app\.Presentations\.Open\(\$env:Graceland_SOURCE, -1, 0, 0\)/);
    expect(script).toMatch(/if \(\$before\.Count -eq 0\) \{ \$app\.Quit\(\) \}/);
    const l = libreOfficeCommand('soffice', evil);
    expect(l.args.slice(-3)).toEqual(['--outdir', evil, join(evil, 'slides.pptx')]);
    expect(l.args.find((x) => x.startsWith('-env:UserInstallation=file:///'))).toBeDefined();
    expect(LIBREOFFICE_PROFILE).toMatch(/DisableMacrosExecution/); expect(() => parseXml(LIBREOFFICE_PROFILE)).not.toThrow();
  });
  test('without either only editable slides are offered', async () => {
    const a = app(fakePdf().host, { office: () => null }); a.dialogs.open = [join(FILES, 'rich.pptx')];
    const doc = (await a.call('documents.open'))!; expect(doc).toMatchObject({ type: 'pptx', pages: 7, exactWith: null });
    await expect(a.call('documents.import', { ticket: doc.ticket, mode: 'pictures', pages: null, steps: false })).rejects.toThrow(/LibreOffice is free/);
  });
  (office?.kind === 'libreoffice' ? test : test.skip)('LibreOffice really makes the PDF; notes and titles come from the slides, hidden ones are left out', async () => {
    const { host, jobs } = fakePdf({ count: 6 }); const a = app(host, { office: () => office }); a.dialogs.open = [join(FILES, 'rich.pptx')];
    const doc = (await a.call('documents.open'))!; expect(doc.exactWith).toBe('libreoffice');
    const r = await a.call('documents.import', { ticket: doc.ticket, mode: 'pictures', pages: '1, 5-7', steps: false });
    expect(jobs.at(-1)).toEqual([1, 5, 6]); expect([r.warnings, r.notes]).toEqual([[], ['Slide 6 is hidden in PowerPoint and was left out.']]);
    expect(a.core.presentations.get(r.ids[0]!).slides.map((s) => [s.label, s.notes])).toEqual([['Цуглааны хуваарь', 'Зарлалыг унших'], ['words 5', 'words 5'], ['words 6', 'words 6']]);
    expect(readdirSync(a.core.paths.temp)).toEqual([]);
  }, 90_000);
});

(office?.kind === 'libreoffice' && process.platform === 'win32' ? test : test.skip)('ending a conversion ends only what was started: another LibreOffice goes on', async () => {
  const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq soffice*', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).split('\n').flatMap((l) => /^"soffice[^"]*","(\d+)"/.exec(l)?.[1] ?? []).sort();
  const before = running();
  for (const how of ['timeout', 'cancel'] as const) {
    const stop = new AbortController(); const dir = tempDir();
    const work = convertToPdf(office!, join(FILES, 'rich.pptx'), dir, stop.signal, how === 'timeout' ? 1200 : 60_000);
    if (how === 'cancel') setTimeout(() => stop.abort(new Error('cancelled')), 1200);
    await expect(work).rejects.toThrow(how === 'timeout' ? /took too long/ : /cancelled/);
    for (let i = 0; i < 50 && running().length > before.length; i++) await new Promise((r) => setTimeout(r, 100));
    expect(running()).toEqual(before);
  }
}, 60_000);

describe('editable PowerPoint slides', () => {
  const load = async (o: Parameters<ReturnType<typeof openApp>['importDocument']>[0] = {}, office: Parameters<typeof openApp>[2] = {}) => {
    const a = openApp(undefined, undefined, office); a.dialogs.open = [join(FILES, 'rich.pptx')];
    const r = (await a.importDocument(o))!; return { a, r, p: a.core.presentations.get(r.ids[0]!) };
  };
  const texts = (els: SlideElement[]) => els.flatMap((e) => (e.type === 'text' ? [e.text] : []));
  const shapes = (els: SlideElement[], shape: string) => els.flatMap((e) => (e.type === 'shape' && e.shape === shape ? [e] : []));
  let p: Presentation; let warnings: string[]; let notes: string[];
  beforeAll(async () => { const x = await load(); p = x.p; warnings = x.r.warnings; notes = x.r.notes; }, 30_000);

  test('a table: words in their cells, colours, and one cell where three were merged', () => {
    const { elements } = p.slides[0]!;
    expect(texts(elements)).toEqual(['Цуглааны хуваарь', 'Өдөр ба цаг', 'Хаана', 'Ням', '10:00', 'Их танхим', 'Лхагва', '19:00', 'Доод танхим', 'Баасан', '18:30', 'Залуучууд']);
    const cells = shapes(elements, 'rect'); expect(cells).toHaveLength(11);
    expect(cells[0]!.width).toBeCloseTo(cells[1]!.width * 2, 0); expect(cells.at(-1)!.fill).toBe('#C0392B');
    expect(cells[0]!.fill).toBe('#4F81BD'); expect(elements.find((e) => e.type === 'text' && e.text === 'Хаана')).toMatchObject({ style: { bold: true, color: '#FFFFFF' } });
    expect(p.slides[0]!.notes).toBe('Зарлалыг унших');
  });
  test('column, bar, line and pie charts are drawn from their numbers, with every name and number', () => {
    const [bars, lines] = [p.slides[1]!.elements, p.slides[2]!.elements];
    for (const t of ['Ирц', '2023', '2025', 'Насанд хүрэгчид', 'Хүүхэд', '120', '72']) expect(texts(bars)).toContain(t);
    const columns = shapes(bars, 'rect').filter((e) => e.x < 900 && e.height > e.width); expect(columns).toHaveLength(6);
    const [first, last] = [columns[0]!, columns[4]!]; expect(last.height / first.height).toBeCloseTo(160 / 120, 1);
    const years = bars.filter((e) => e.type === 'text' && e.text === '2023' && e.x > 900)[0]!; expect(years.y).toBeGreaterThan(bars.filter((e) => e.type === 'text' && e.text === '2025' && e.x > 900)[0]!.y);
    expect(texts(lines)).toEqual(expect.arrayContaining(['1-р сар', '2.5', '-1.2', '4.75', 'Туслалцаа: 50%', 'Байр: 30%']));
    // The missing month leaves a gap: only the last two are joined.
    expect(shapes(lines, 'line').filter((e) => e.stroke !== '#00000040')).toHaveLength(1);
    expect(lines.filter((e) => e.type === 'image')).toHaveLength(1);
  });
  test('groups turn as one, lines run between their corners, gradients and pictures become backgrounds', () => {
    const { elements, background } = p.slides[4]!;
    expect(background).toEqual({ type: 'gradient', angle: 0, stops: [{ color: '#0B3B47', at: 0 }, { color: '#F3BE45', at: 100 }] });
    const [left, right] = [elements.find((e) => e.type === 'text' && e.text === 'Зүүн')!, shapes(elements, 'ellipse')[0]!];
    const centre = (e: SlideElement) => [Math.round(e.x + e.width / 2), Math.round(e.y + e.height / 2)];
    // Side by side before; a quarter turn puts one above the other.
    expect(centre(left)[0]).toBe(centre(right)[0]); expect(centre(right)[1]! - centre(left)[1]!).toBe(576); expect([left.rotation, right.rotation]).toEqual([90, 90]);
    const line = shapes(elements, 'line')[0]!; expect(line).toMatchObject({ stroke: '#FFFFFF', width: expect.closeTo(Math.hypot(432, 576), 0) }); expect(line.rotation).toBeCloseTo((Math.atan2(-576, 432) * 180) / Math.PI, 1);
    expect(p.slides[5]!.background).toMatchObject({ type: 'image', fit: 'cover' });
  });
  test('what is left out is named with its slide', async () => {
    expect(p.slides).toHaveLength(7);
    expect(warnings).toEqual(['Not imported from slide 4: 1 chart.', 'Not imported from slide 5: 1 drawn shape.', 'Not imported from slide 7: 5 animations.']);
    expect(notes).toEqual(['Slide 6 was hidden in PowerPoint and is now visible.']);
    const { r } = await load({ pages: '4' }, { office: () => ({ kind: 'libreoffice', path: 'x' }) });
    expect(r.warnings).toEqual(['Not imported from slide 4: 1 chart.']);
  }, 20_000);
  test('one slide per click: the list line by line, then two things at once', async () => {
    const { r, p: steps } = await load({ pages: '7', steps: true });
    expect(steps.slides.map((s) => s.label)).toEqual(['Slide 7 (1/4)', 'Slide 7 (2/4)', 'Slide 7 (3/4)', 'Slide 7 (4/4)']);
    expect(steps.slides.map((s) => texts(s.elements).slice(1).map((t) => t.split('\n')))).toEqual([[['Итгэл', '', '']], [['Итгэл', 'Найдвар', '']], [['Итгэл', 'Найдвар', 'Хайр']], [['Итгэл', 'Найдвар', 'Хайр'], ['1 Коринт 13:13']]]);
    expect(steps.slides.map((s) => s.elements.filter((e) => e.type === 'image').length)).toEqual([0, 0, 0, 1]);
    expect(new Set(steps.slides.flatMap((s) => s.elements.map((e) => e.id))).size).toBe(steps.slides.flatMap((s) => s.elements).length);
    expect(r.warnings).toEqual(['Not imported from slide 7: 1 animation.']);
  }, 20_000);
});

describe('charts', () => {
  test('axis steps are round and cover the numbers', () => {
    expect([axis(0, 160), axis(-1.2, 4.75), axis(0, 0.73), axis(0, 0)].map((t) => [t[0], t.at(-1)])).toEqual([[0, 200], [-2, 6], [0, 0.8], [0, 0.25]]);
  });
  test('kinds that are not drawn and charts with far too many numbers are refused', () => {
    const chart = (inner: string) => readChart(parseXml(`<c:chartSpace xmlns:c="c"><c:chart><c:plotArea>${inner}</c:plotArea></c:chart></c:chartSpace>`), () => null, new Map());
    const ser = (n: number) => `<c:ser><c:val><c:numRef><c:numCache><c:ptCount val="${n}"/>${Array.from({ length: n }, (_, i) => `<c:pt idx="${i}"><c:v>${i}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>`;
    expect([chart(`<c:radarChart>${ser(3)}</c:radarChart>`), chart(`<c:barChart>${ser(3)}</c:barChart><c:areaChart/>`), chart('<c:barChart/>')]).toEqual([null, null, null]);
    const many = chart(`<c:barChart>${ser(120)}</c:barChart>`)!; expect(drawChart(many, { x: 0, y: 0, width: 1000, height: 600 }, '#000000')).toBeNull();
    expect(existsSync(FILES)).toBe(true);
  });
});
