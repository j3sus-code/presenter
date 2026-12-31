import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { createCore, type AppCore, type CoreOptions } from '../../src/main/app-core';
import { writeZip, type ZipInput } from '../../src/main/core/zip';
import { createHandlers, dispatch, type Handlers, type Shell } from '../../src/main/handlers';
import { DisplayManager, type OutputHost } from '../../src/main/modules/display';
import type { BibleFile } from '../../src/main/modules/bible';
import type { Channel } from '../../src/shared/channels';
import type { Args, Result } from '../../src/shared/contract';

const cleanups: (() => void)[] = [];
afterEach(() => { for (const c of cleanups.splice(0).reverse()) c(); });

export function tempDir(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'Graceland-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}
export function openCore(dataDir = tempDir(), { ffmpeg = true, ...o }: Omit<Partial<CoreOptions>, 'dataDir' | 'ffmpegPath'> & { ffmpeg?: boolean } = {}): AppCore {
  const core = createCore({ automaticSync: false, office: () => null, ...o, dataDir, ffmpegPath: ffmpeg ? ffmpegPath : null });
  cleanups.push(() => core.shutdown());
  return core;
}

export class FakeHost implements OutputHost {
  isOpen = false;
  open() { this.isOpen = true; } place() { /* nowhere to go */ } hide() { /* not shown */ } close() { this.isOpen = false; } reload() { /* nothing to load */ }
}
/** The whole backend behind the real IPC dispatcher; only windows and file dialogs are replaced. */
export function openApp(dataDir = tempDir(), onLibraryReplaced?: () => void, options: Partial<CoreOptions> = {}) {
  const events: [string, unknown][] = [];
  const core = openCore(dataDir, { emit: (e, p) => { events.push([e, p]); }, onLibraryReplaced, ...options });
  const host = new FakeHost();
  const displays = new DisplayManager({
    screen: { all: () => [{ id: 1, label: 'Laptop', bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 0, width: 1440, height: 860 }, scaleFactor: 1 }], primaryId: () => 1, operatorId: () => 1 },
    host, now: () => Date.now(), rememberedKey: () => core.settings.get().audienceDisplayKey, remember: (audienceDisplayKey) => { core.settings.update({ audienceDisplayKey }); }, onStatus: (s) => core.live.setOutput(s), onDisplays: () => undefined,
  });
  const dialogs = { open: null as string[] | null, save: null as string | null, folder: null as string | null, suggested: '' };
  const none = () => undefined;
  const shell: Shell = { version: '0.0.0', openFiles: async () => dialogs.open, openFolder: async () => dialogs.folder, saveFile: async (o) => { dialogs.suggested = o.defaultName; return dialogs.save; }, openUserGuide: none, toggleFullscreen: none, zoom: none, minimize: none, quit: none, identifyDisplays: none };
  const handlers: Handlers = createHandlers(core, displays, shell);
  const raw = (channel: Channel, ...args: unknown[]) => dispatch(handlers, core, channel, args);
  const call = async <C extends Channel>(channel: C, ...args: Args<C>): Promise<Result<C>> => {
    const r = await raw(channel, ...args);
    if (!r.ok) throw new Error(r.message);
    return r.data as Result<C>;
  };
  /** Opens the chosen file and imports it the way the dialog's defaults do. */
  const importDocument = async (o: Partial<Args<'documents.import'>[0]> = {}) => {
    const doc = await call('documents.open');
    return doc && call('documents.import', { ticket: doc.ticket, mode: 'editable', pages: null, steps: false, ...o });
  };
  return { importDocument, core, host, displays, dialogs, events, handlers, raw, call };
}

export function ffmpeg(...args: string[]): void { execFileSync(ffmpegPath!, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true }); }
export const makeImage = (file: string, size = '64x48', color = 'red'): string => { ffmpeg('-f', 'lavfi', '-i', `color=${color}:s=${size}`, '-frames:v', '1', file); return file; };
export const makeVideo = (file: string, ...codec: string[]): string => { ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=160x90:r=10:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', ...codec, file); return file; };
export const makeAudio = (file: string, ...codec: string[]): string => { ffmpeg('-f', 'lavfi', '-i', 'sine=d=1', ...codec, file); return file; };
export const writeText = (file: string, text: string | Buffer): string => { writeFileSync(file, text); return file; };

export async function makeZip(file: string, entries: Record<string, string | Buffer>): Promise<string> {
  mkdirSync(join(file, '..'), { recursive: true });
  await writeZip(file, Object.entries(entries).map(([name, data]): ZipInput => ({ name, data: Buffer.from(data) })));
  return file;
}
export const smallBible = (patch: Partial<BibleFile> = {}): BibleFile => ({
  format: 'Graceland-bible', version: 1, code: 'TST', name: 'Test Bible', language: 'mn', copyright: '© Test',
  books: [{ number: 1, name: 'Эхлэл', chapters: [['Эхэндээ Бурхан тэнгэр, газрыг бүтээжээ.', 'Байгаль ёс тогтов.', ''], ['Second chapter.']] }, { number: 43, name: 'Иохан', chapters: [['Эхэнд Үг байсан.']] }], ...patch,
});
