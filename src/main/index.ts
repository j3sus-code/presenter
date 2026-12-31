import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { hostname } from 'node:os';
import { join, resolve } from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { app, BrowserWindow, dialog, Menu, powerSaveBlocker, screen, type Input } from 'electron';
import { language, setLanguage, t } from '../shared/i18n';
import type { LiveState } from '../shared/live';
import { matchShortcut } from '../shared/shortcuts';
import { createCore, languageOf, type AppCore, type Emit } from './app-core';
import { toUserMessage, UserError } from './core/errors';
import { registerIpc } from './electron/ipc';
import { identifyDisplays, OutputWindow } from './electron/output-window';
import { PdfWindow } from './electron/pdf-window';
import { PlayerWindow } from './electron/player-window';
import { handleSchemes, registerSchemes } from './electron/protocols';
import { APP_ORIGIN, DEV_URL, lockDown, SECURE_PREFERENCES, secureSession } from './electron/security';
import { createHandlers, type Shell } from './handlers';
import { DisplayManager, type RawDisplay } from './modules/display';
import { isShowing } from './modules/live';
import { pageFiles } from './modules/network/files';


const mac = process.platform === 'darwin';
const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
const icon = join(resources, 'icon.png');

app.setName('Graceland');
if (process.env.GRACELAND_DATA_DIR) {
  const dir = resolve(process.env.GRACELAND_DATA_DIR);
  mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
} else {
  // Migrate data from the old "Chancel" directory if it exists and the new one does not.
  const oldDir = join(app.getPath('userData'), '..', 'Chancel');
  const newDir = app.getPath('userData');
  if (existsSync(oldDir) && !existsSync(join(newDir, 'graceland.db'))) {
    try { renameSync(oldDir, newDir); } catch { /* new dir may already exist; user restores from backup */ }
  }
}
// Clips must start with sound when the operator goes live, without a click in the audience window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
registerSchemes();

let operator: BrowserWindow | null = null;
let guide: BrowserWindow | null = null;
let core: AppCore | null = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (operator?.isMinimized()) operator.restore(); operator?.focus(); });
  app.whenReady().then(start).catch(fatal);
}
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => core?.shutdown());

const emit: Emit = (event, payload) => { if (operator && !operator.isDestroyed()) operator.webContents.send(event, payload); };

/** Chromium has no Mongolian of its own, so app.getLocale() says "en-US" on a Mongolian computer. The system's own list does name it. */
const systemLocale = (): string => app.getPreferredSystemLanguages()[0] ?? app.getLocale();

function openCore(): AppCore {
  // For anything that goes wrong before the settings can be read.
  setLanguage(languageOf(systemLocale()));
  const dataDir = app.getPath('userData');
  const pdf = new PdfWindow();
  const make = () => createCore({
    dataDir, ffmpegPath, emit, locale: systemLocale(), version: app.getVersion(), hostName: hostname(), pdf, networkFiles: () => pageFiles(join(import.meta.dirname, '../renderer')),
    player: (events) => new PlayerWindow(events), onLibraryReplaced: () => operator?.webContents.reload(),
  });
  try { return make(); } catch (e) {
    if (e instanceof UserError) throw e;
    // A damaged library must not lock a church out on Sunday; the file itself is always kept.
    const file = join(dataDir, 'graceland.db');
    const choice = dialog.showMessageBoxSync({
      type: 'error', title: 'Graceland', message: t('The library could not be opened.'), detail: `${toUserMessage(e)}\n\n${t('You can start with an empty library and then restore a backup. The damaged file is kept in the data folder.')}`,
      buttons: [t('Quit'), t('Start with an empty library')], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (choice !== 1) { app.exit(1); throw e; }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const s of ['', '-wal', '-shm']) if (existsSync(file + s)) renameSync(file + s, `${file}.damaged-${stamp}${s}`);
    return make();
  }
}

function start(): void {
  secureSession();
  const c = (core = openCore());
  c.log.info(`Graceland ${app.getVersion()} started on ${process.platform}`);
  handleSchemes({ renderer: join(import.meta.dirname, '../renderer'), guide: join(resources, 'guide') }, c.media, (e) => c.log.error('media protocol', e));

  const output = new OutputWindow({
    frame: () => c.live.frame(),
    onReady: () => { if (c.live.state.output.health === 'recovering') c.live.resumeMedia(); displays.rendererReady(); },
    onProgress: (p) => { c.live.progress(p); emit('live.mediaProgress', p); },
    onCrash: () => { c.log.warn('Audience renderer ended unexpectedly'); displays.crashed(); },
    onClosedByUser: () => displays.windowClosed(isShowing(c.live.state)),
    onKey: (input) => onOutputKey(c, displays, input),
  });
  const displays: DisplayManager = new DisplayManager({
    screen: {
      all: () => screen.getAllDisplays().map((d): RawDisplay => ({ id: d.id, label: d.label, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor })),
      primaryId: () => screen.getPrimaryDisplay().id,
      operatorId: () => (operator && !operator.isDestroyed() ? screen.getDisplayMatching(operator.getBounds()).id : screen.getPrimaryDisplay().id),
    },
    host: output, now: () => performance.now(),
    rememberedKey: () => c.settings.get().audienceDisplayKey, remember: (key) => { c.settings.update({ audienceDisplayKey: key }); emit('data.changed', { areas: ['settings'] }); },
    onStatus: (s) => c.live.setOutput(s), onDisplays: (d) => emit('live.displays', d),
  });
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(event as 'display-added', () => displays.displaysChanged());

  let awake: number | null = null;
  c.live.onChange((s: LiveState) => {
    output.send(c.live.frame());
    if (isShowing(s) && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep');
    if (!isShowing(s) && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
  });
  let playing: number | null = null;
  c.music.onChange((s) => {
    if (s.playing && playing === null) playing = powerSaveBlocker.start('prevent-app-suspension');
    if (!s.playing && playing !== null) { powerSaveBlocker.stop(playing); playing = null; }
  });
  app.on('will-quit', () => output.close());

  const handlers = createHandlers(c, displays, createShell(() => displays.list()));
  registerIpc(c, handlers, () => operator);
  setMenu();
  operator = createOperatorWindow(c);
  c.network.apply();
  c.sharing.start();
  operator.webContents.once('did-finish-load', () => {
    // After first paint: about a second of work, in small steps.
    setTimeout(() => { c.installBundledBibles(join(resources, 'bibles')).catch((e: unknown) => { if (!quitting) c.log.error('Installing the bundled Bibles failed', e); }); }, 400);
  });
}

function createOperatorWindow(c: AppCore): BrowserWindow {
  const w = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, show: false, title: 'Graceland', backgroundColor: '#111315', ...(existsSync(icon) && { icon }),
    ...(mac ? { titleBarStyle: 'hiddenInset' as const } : { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#191c1f', symbolColor: '#eceae4', height: 40 } }),
    webPreferences: { ...SECURE_PREFERENCES, preload: join(import.meta.dirname, '../preload/operator.js') },
  });
  lockDown(w.webContents);
  w.once('ready-to-show', () => w.show());
  w.on('close', (e) => {
    if (quitting || !c.live.state.live) return;
    e.preventDefault();
    void dialog.showMessageBox(w, {
      type: 'warning', title: 'Graceland', message: t('A presentation is live.'), detail: t('Closing Graceland will end it and the audience screen will go dark.'),
      buttons: [t('Keep presenting'), t('End and close')], defaultId: 0, cancelId: 0, noLink: true,
    }).then(({ response }) => { if (response === 1) { quitting = true; app.quit(); } });
  });
  w.on('closed', () => { operator = null; quitting = true; app.quit(); });
  // The live output does not depend on this window, so it can simply be loaded again.
  w.webContents.on('render-process-gone', (_e, details) => {
    c.log.warn(`Operator renderer ended: ${details.reason}`);
    if (!quitting && !w.isDestroyed() && details.reason !== 'clean-exit') w.webContents.reload();
  });
  void w.loadURL(`${DEV_URL ?? APP_ORIGIN}/operator.html`).catch((e: unknown) => c.log.error('Loading the operator window failed', e));
  return w;
}

/** Shortcuts keep working when the audience window has the keyboard. */
function onOutputKey(c: AppCore, displays: DisplayManager, input: Input): boolean {
  if (input.type !== 'keyDown') return false;
  const action = matchShortcut(c.settings.get().shortcuts, { key: input.key, code: input.code, ctrl: input.control, alt: input.alt, shift: input.shift, meta: input.meta });
  if (!action) return false;
  if (input.isAutoRepeat) return true;
  switch (action) {
    case 'next': case 'previous': c.live.command({ type: action }); break;
    case 'black': case 'clear': case 'logo': c.live.command({ type: 'screen', screen: action }); break;
    case 'restore': c.live.command({ type: 'screen', screen: 'slides' }); break;
    case 'exitFullscreen': displays.setFullscreen(false); break;
    case 'goLive': break; // What to start is chosen in the operator window.
  }
  return true;
}

function createShell(list: () => ReturnType<DisplayManager['list']>): Shell {
  return {
    version: app.getVersion(),
    openFiles: async ({ title, filters, multiple }) => {
      const r = await dialog.showOpenDialog(operator!, { title, filters, properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'] });
      return r.canceled || !r.filePaths.length ? null : r.filePaths;
    },
    openFolder: async ({ title }) => {
      const r = await dialog.showOpenDialog(operator!, { title, properties: ['openDirectory', 'createDirectory'] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    saveFile: async ({ title, defaultName, filters }) => {
      const r = await dialog.showSaveDialog(operator!, { title, filters, defaultPath: join(app.getPath('documents'), defaultName) });
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    openUserGuide: () => {
      const page = [`user-guide.${language()}.html`, 'user-guide.html'].find((name) => existsSync(join(resources, 'guide', name)));
      if (!page) throw new UserError(t('The user guide is not included in this version.'));
      if (guide && !guide.isDestroyed()) { guide.focus(); return; }
      guide = new BrowserWindow({ width: 980, height: 820, title: t('Graceland user guide'), backgroundColor: '#ffffff', autoHideMenuBar: true, webPreferences: SECURE_PREFERENCES });
      guide.removeMenu();
      lockDown(guide.webContents);
      guide.on('closed', () => { guide = null; });
      void guide.loadURL(`app://guide/${page}`).catch(() => undefined);
    },
    toggleFullscreen: () => operator?.setFullScreen(!operator.isFullScreen()),
    zoom: (direction) => {
      const contents = operator?.webContents;
      if (contents) contents.setZoomLevel(direction === 'reset' ? 0 : Math.min(3, Math.max(-2, contents.getZoomLevel() + (direction === 'in' ? 0.5 : -0.5))));
    },
    minimize: () => operator?.minimize(),
    quit: () => operator?.close(),
    identifyDisplays: () => identifyDisplays(list()),
  };
}

function setMenu(): void {
  // The operator window draws its own menu; macOS needs a native one for copy, paste and quit.
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
}

function fatal(e: unknown): void {
  dialog.showErrorBox(t('Graceland could not start'), toUserMessage(e));
  app.exit(1);
}
