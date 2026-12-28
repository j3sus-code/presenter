/** Every menu item and app-level shortcut. enabled() and label() are read when a menu opens or a key is pressed. */
import { toast } from 'sonner';
import { accelerator, describeAccelerator, type KeyPress } from '@shared/shortcuts';
import type { ShortcutAction } from '@shared/model';
import { useData } from '@/stores/data';
import { openDialog, pickMedia, pickTheme } from '@/stores/dialogs';
import { presentationDoc, serviceDoc } from '@/stores/documents';
import { cover, endLive, onAirSlide, output, restore, send, slideMedia, useLive } from '@/stores/live';
import { activeGuard, go, goWith, useNav } from '@/stores/nav';
import * as W from '@/stores/workspace';
import { attempt, api } from './api';
import { exported, importDocs, importMedia } from './importing';

export interface Command { label: () => string; keys?: string[]; action?: ShortcutAction; enabled?: () => boolean; checked?: () => boolean; run: () => void }

const ws = () => W.useWorkspace.getState();
const live = () => useLive.getState().state;
const isLive = () => !!live()?.live;
const onPage = (...pages: string[]) => pages.includes(useNav.getState().page);
const docOpen = () => onPage('workspace') && W.editing();
const slidesHere = () => onPage('workspace') && !!W.currentPlaylist()?.slides.length;
const element = () => docOpen() && ws().mode === 'edit' && ws().elements.length > 0;
const store = () => (docOpen() ? presentationDoc : onPage('services') ? serviceDoc : null);
const transport = () => (isLive() && slideMedia(onAirSlide(live())) ? live()!.transport : null);
const cmd = (label: string | (() => string), run: () => unknown, extra: Omit<Command, 'label' | 'run'> = {}): Command => ({ label: typeof label === 'string' ? () => label : label, run: () => void run(), ...extra });

export async function save(): Promise<void> {
  const guard = activeGuard();
  if (guard) { await guard.save(); return; }
  const s = store();
  if (s && !(await s.flush())) toast.error(`Not saved: ${s.use.getState().error}`);
}
async function insertPicked(types: ('image' | 'video' | 'audio')[], title: string) {
  const asset = await pickMedia({ title, types });
  if (asset) W.insertMedia(asset);
}
async function backgroundFromMedia() {
  const asset = await pickMedia({ title: 'Choose a slide background', types: ['image', 'video'] });
  if (!asset) return;
  W.editSlides(W.selectedSlides().map((s) => s.id), (s) => ({ ...s, background: asset.type === 'video' ? { type: 'video', mediaId: asset.id, fit: 'cover', dim: 0.3, loop: true } : { type: 'image', mediaId: asset.id, fit: 'cover', dim: 0.3 } }));
}
async function applyTheme(all: boolean) {
  const theme = await pickTheme(all ? 'Apply a theme to every slide' : 'Apply a theme to the selected slides', presentationDoc.get()?.themeId ?? null);
  if (theme) W.themeSlides(theme, all);
}
const opened = async (page: 'songs' | 'services', work: Promise<{ ids: string[] } | null>) => { const r = await work; if (r?.ids[0]) await go(page, r.ids[0]); };

export const commands = {
  newPresentation: cmd('New presentation…', () => openDialog({ type: 'new-presentation' }), { keys: ['Ctrl+N'] }),
  newService: cmd('New service…', () => goWith('services', 'new')),
  newSong: cmd('New song', () => go('songs', 'new')),
  open: cmd('Open…', () => openDialog({ type: 'open' }), { keys: ['Ctrl+O'] }),
  save: cmd('Save', save, { keys: ['Ctrl+S'], enabled: () => !!activeGuard() || (store()?.use.getState().status ?? 'saved') !== 'saved' }),
  importPresentation: cmd('Presentation (.chancel, .pptx)…', async () => { const r = await importDocs(api.presentations.import(), 'presentation'); if (r?.ids[0]) await W.openPresentation(r.ids[0]); }),
  importSongs: cmd('Songs (text, OpenLyrics)…', () => opened('songs', importDocs(api.songs.import(), 'song'))),
  importService: cmd('Service…', () => opened('services', importDocs(api.services.import(), 'service'))),
  importTheme: cmd('Theme…', async () => { if (await importDocs(api.themes.import(), 'theme')) await go('templates'); }),
  exportPresentation: cmd('Presentation…', async () => { if (await presentationDoc.flush()) await exported(api.presentations.export(presentationDoc.get()!.id)); }, { enabled: () => !!presentationDoc.get() }),
  exportService: cmd('Service…', async () => { if (await serviceDoc.flush()) await exported(api.services.export(serviceDoc.get()!.id)); }, { enabled: () => !!serviceDoc.get() && onPage('services') }),
  exportSong: cmd('Song…', () => exported(api.songs.export([useNav.getState().ids.songs!])), { enabled: () => onPage('songs') && !!useNav.getState().ids.songs && useNav.getState().ids.songs !== 'new' }),
  exportTheme: cmd('Theme…', () => exported(api.themes.export(useNav.getState().ids.templates!)), { enabled: () => onPage('templates') && !!useNav.getState().ids.templates }),
  quit: cmd(() => (useData.getState().info?.platform === 'darwin' ? 'Quit Chancel' : 'Exit'), () => api.app.quit(), { keys: ['Ctrl+Q'] }),

  undo: cmd('Undo', () => store()?.undo(), { keys: ['Ctrl+Z'], enabled: () => !!store()?.use.getState().past.length }),
  redo: cmd('Redo', () => store()?.redo(), { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], enabled: () => !!store()?.use.getState().future.length }),
  cut: cmd('Cut', W.cut, { keys: ['Ctrl+X'], enabled: () => docOpen() && slidesHere() }),
  copy: cmd('Copy', W.copy, { keys: ['Ctrl+C'], enabled: slidesHere }),
  paste: cmd('Paste', W.paste, { keys: ['Ctrl+V'], enabled: () => docOpen() && !!ws().clipboard }),
  duplicate: cmd('Duplicate', W.duplicate, { keys: ['Ctrl+D'], enabled: () => docOpen() && slidesHere() }),
  remove: cmd(() => (element() ? 'Delete object' : 'Delete slide'), W.remove, { keys: ['Delete', 'Backspace'], enabled: () => docOpen() && slidesHere() }),
  selectAll: cmd('Select all slides', W.selectAll, { keys: ['Ctrl+A'], enabled: slidesHere }),
  bringFront: cmd('Bring to front', () => W.arrangeElement('front'), { keys: ['Ctrl+Shift+BracketRight'], enabled: element }),
  bringForward: cmd('Bring forward', () => W.arrangeElement('forward'), { keys: ['Ctrl+BracketRight'], enabled: element }),
  sendBackward: cmd('Send backward', () => W.arrangeElement('backward'), { keys: ['Ctrl+BracketLeft'], enabled: element }),
  sendBack: cmd('Send to back', () => W.arrangeElement('back'), { keys: ['Ctrl+Shift+BracketLeft'], enabled: element }),

  viewGrid: cmd('Slide grid', () => W.useWorkspace.setState({ mode: 'grid', elements: [], editingText: null }), { keys: ['Ctrl+1'], enabled: slidesHere, checked: () => ws().mode === 'grid' }),
  viewEdit: cmd('Edit slide', () => W.useWorkspace.setState({ mode: 'edit' }), { keys: ['Ctrl+2'], enabled: () => docOpen() && slidesHere(), checked: () => ws().mode === 'edit' }),
  thumbsBigger: cmd('Larger thumbnails', () => W.setThumb(ws().thumb + 40), { keys: ['Ctrl+Period'], enabled: () => slidesHere() && ws().thumb < 380 }),
  thumbsSmaller: cmd('Smaller thumbnails', () => W.setThumb(ws().thumb - 40), { keys: ['Ctrl+Comma'], enabled: () => slidesHere() && ws().thumb > 140 }),
  inspector: cmd('Preview and inspector panel', () => W.useWorkspace.setState((s) => ({ inspector: !s.inspector })), { keys: ['Ctrl+I'], enabled: () => onPage('workspace'), checked: () => ws().inspector }),
  sidebar: cmd('Sidebar labels', () => useNav.setState((s) => ({ collapsed: !(s.collapsed ?? window.innerWidth < 1280) })), { keys: ['Ctrl+B'], checked: () => !(useNav.getState().collapsed ?? window.innerWidth < 1280) }),
  zoomIn: cmd('Zoom in', () => api.app.zoom('in'), { keys: ['Ctrl+Equal'] }),
  zoomOut: cmd('Zoom out', () => api.app.zoom('out'), { keys: ['Ctrl+Minus'] }),
  zoomReset: cmd('Actual size', () => api.app.zoom('reset'), { keys: ['Ctrl+0'] }),

  newSlide: cmd('Slide', () => W.addSlide(), { keys: ['Ctrl+M'], enabled: docOpen }),
  insertText: cmd('Text box', W.insertText, { keys: ['Ctrl+T'], enabled: docOpen }),
  insertImage: cmd('Picture…', () => insertPicked(['image'], 'Insert a picture'), { enabled: docOpen }),
  insertVideo: cmd('Video…', () => insertPicked(['video'], 'Insert a video'), { enabled: docOpen }),
  insertRect: cmd('Rectangle', () => W.insertShape('rect'), { enabled: docOpen }),
  insertEllipse: cmd('Ellipse', () => W.insertShape('ellipse'), { enabled: docOpen }),
  insertLine: cmd('Line', () => W.insertShape('line'), { enabled: docOpen }),
  insertLogo: cmd('Church logo', W.insertLogo, { enabled: docOpen }),

  // Only where the slide it sends can be seen.
  goLive: cmd(() => (isLive() ? 'Send selected slide' : 'Go live'), () => W.sendSelected(), { action: 'goLive', enabled: () => onPage('workspace') && W.canSend() }),
  next: cmd('Next slide', () => W.step(1), { action: 'next', enabled: () => isLive() || W.canSend() }),
  previous: cmd('Previous slide', () => W.step(-1), { action: 'previous', enabled: () => isLive() || W.canSend() }),
  black: cmd('Black screen', () => cover('black'), { action: 'black', enabled: isLive, checked: () => live()?.screen === 'black' }),
  clear: cmd('Clear text', () => cover('clear'), { action: 'clear', enabled: isLive, checked: () => live()?.screen === 'clear' }),
  logo: cmd('Show logo', () => cover('logo'), { action: 'logo', enabled: isLive, checked: () => live()?.screen === 'logo' }),
  restore: cmd('Restore slides', restore, { action: 'restore', enabled: () => isLive() && live()?.screen !== 'slides' }),
  updateLive: cmd('Update live slides', W.updateLive, { keys: ['Ctrl+U'], enabled: () => isLive() && !!ws().pending }),
  showLive: cmd('Show what is on air', W.showLive, { keys: ['Ctrl+L'], enabled: isLive }),
  backToService: cmd(() => { const p = W.interrupted(); return p ? `Back to ${p.name}` : 'Back to the service'; }, W.backToService, { keys: ['Ctrl+Shift+L'], enabled: () => !!W.interrupted() }),
  endLive: cmd('End live session…', endLive, { enabled: isLive }),
  themeAll: cmd('Apply theme to all slides…', () => applyTheme(true), { enabled: docOpen }),
  themeSelected: cmd('Apply theme to selected slides…', () => applyTheme(false), { enabled: () => docOpen() && slidesHere() }),

  mediaLibrary: cmd('Open media library', () => go('media')),
  mediaImport: cmd('Import files…', importMedia, { keys: ['Ctrl+Shift+I'] }),
  slideBackground: cmd('Set slide background…', backgroundFromMedia, { enabled: () => docOpen() && slidesHere() }),
  playPause: cmd(() => (transport()?.playing ? 'Pause' : 'Play'), () => { const t = transport(); if (t) void send({ type: 'transport', patch: { playing: !t.playing } }); }, { keys: ['Ctrl+Space'], enabled: () => !!transport() }),
  mute: cmd(() => (transport()?.muted ? 'Unmute' : 'Mute'), () => { const t = transport(); if (t) void send({ type: 'transport', patch: { muted: !t.muted } }); }, { enabled: () => !!transport() }),

  biblePassage: cmd('Go to a passage…', () => goWith('bible', 'reference'), { keys: ['Ctrl+G'] }),
  bibleSearch: cmd('Search the Bible…', () => goWith('bible', 'search'), { keys: ['Ctrl+Shift+F'] }),
  bibleHistory: cmd('Recent and favourite passages', () => goWith('bible', 'saved')),
  bibleImport: cmd('Import a translation…', async () => { const t = await importTranslation(); if (t) await go('bible'); }),

  backupNow: cmd('Back up now', () => attempt(api.backup.create({ includeMedia: false }), 'Backup created. Media files are not included.')),
  backups: cmd('Backup and restore', () => go('settings', 'backup')),
  shortcutSettings: cmd('Customise live shortcuts', () => go('settings', 'shortcuts')),
  settings: cmd('Settings', () => go('settings')),

  outputToggle: cmd(() => (live()?.output.open ? 'Close audience window' : 'Open audience window'), () => output(live()?.output.open ? api.live.closeOutput() : api.live.openOutput())),
  outputFullscreen: cmd('Audience window full screen', () => output(api.live.setFullscreen(!live()?.output.fullscreen)), { enabled: () => !!live()?.output.open, checked: () => !!live()?.output.fullscreen }),
  identify: cmd('Identify displays', () => attempt(api.live.identifyDisplays())),
  displays: cmd('Audience display settings', () => go('settings', 'output')),
  minimize: cmd('Minimise', () => api.app.minimize()),
  fullscreen: cmd('Full screen', () => api.app.toggleFullscreen(), { keys: ['F11'] }),

  guide: cmd('User guide', () => attempt(api.app.openUserGuide()), { keys: ['F1'] }),
  shortcuts: cmd('Keyboard shortcuts', () => openDialog({ type: 'shortcuts' }), { keys: ['Ctrl+Slash'] }),
  about: cmd('About Chancel', () => go('settings', 'about')),
} satisfies Record<string, Command>;
export type CommandId = keyof typeof commands;

export async function importTranslation() {
  const work = api.bible.importTranslation();
  let name = '';
  await attempt(work.then((t) => { name = t?.name ?? ''; }));
  if (name) toast.success(`${name} was added.`);
  return name || null;
}

const KEY_NAMES: Record<string, string> = { Equal: '+', Minus: '-', Slash: '/', BracketLeft: '[', BracketRight: ']', Delete: 'Del' };
export const describeKeys = (a: string): string => describeAccelerator(a).split(' + ').map((k) => KEY_NAMES[k] ?? k).join(' + ');
export function hintOf(id: CommandId | ShortcutAction): string | undefined {
  const c: Pick<Command, 'action' | 'keys'> = id === 'exitFullscreen' ? { action: id } : commands[id];
  const key = c.action ? useData.getState().settings.shortcuts[c.action]?.[0] : c.keys?.[0];
  return key && describeKeys(key);
}
const all: Command[] = Object.values(commands);
export const appShortcutList = (): [string, string][] => all.filter((c) => c.keys).map((c) => [c.label().replace('…', ''), describeKeys(c.keys![0]!)]);
/** The app command that already uses this accelerator, if any. */
export const reservedFor = (accel: string): string | null => all.find((c) => c.keys?.includes(accel))?.label().replace('…', '') ?? null;
export function matchCommand(k: KeyPress): Command | null {
  // Command on macOS stands in for Ctrl.
  const pressed = accelerator({ ...k, ctrl: k.ctrl || k.meta, meta: false });
  return pressed ? (all.find((c) => c.keys?.includes(pressed)) ?? null) : null;
}
