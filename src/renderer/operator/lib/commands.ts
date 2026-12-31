/** Every menu item and app-level shortcut. enabled() and label() are read when a menu opens or a key is pressed. */
import { t } from '@shared/i18n';
import { toast } from 'sonner';
import { accelerator, describeAccelerator, type KeyPress } from '@shared/shortcuts';
import type { ShortcutAction } from '@shared/model';
import { updateSettings, useData } from '@/stores/data';
import { openDialog, pickMedia, pickTheme } from '@/stores/dialogs';
import { presentationDoc, serviceDoc } from '@/stores/documents';
import { canRestore, cover, endLive, isShowing, onAirSlide, output, restore, send, slideMedia, useLive } from '@/stores/live';
import { chooseMusic, hasMusic, music, useMusic } from '@/stores/music';
import { activeGuard, go, goWith, useNav } from '@/stores/nav';
import { sharing, useSharing } from '@/stores/sharing';
import { openTool } from '@/stores/tools';
import * as W from '@/stores/workspace';
import { act, attempt, api } from './api';
import { importDocument } from './documents';
import { shownName } from './format';
import { exported, importDocs, importMedia } from './importing';
import { once } from './once';

export interface Command { label: () => string; keys?: string[]; action?: ShortcutAction; enabled?: () => boolean; checked?: () => boolean; run: () => void }

const ws = () => W.useWorkspace.getState();
const live = () => useLive.getState().state;
const isLive = () => !!live()?.live;
const showing = () => isShowing(live());
const onPage = (...pages: string[]) => pages.includes(useNav.getState().page);
const docOpen = () => onPage('workspace') && W.editing();
const slidesHere = () => onPage('workspace') && !!W.currentPlaylist()?.slides.length;
const element = () => docOpen() && ws().mode === 'edit' && ws().elements.length > 0;
const store = () => (docOpen() ? presentationDoc : onPage('services') ? serviceDoc : null);
const transport = () => (isLive() && slideMedia(onAirSlide(live())) ? live()!.transport : null);
const cmd = (label: () => string, run: () => unknown, extra: Omit<Command, 'label' | 'run'> = {}): Command => ({ label, run: () => void run(), ...extra });

export async function save(): Promise<void> {
  const guard = activeGuard();
  if (guard) { await guard.save(); return; }
  const s = store();
  if (s && !(await s.flush())) toast.error(t('Not saved: {error}', { error: s.use.getState().error ?? '' }));
}
async function insertPicked(types: ('image' | 'video' | 'audio')[], title: string) {
  const asset = await pickMedia({ title, types });
  if (asset) W.insertMedia(asset);
}
async function backgroundFromMedia() {
  const asset = await pickMedia({ title: t('Choose a slide background'), types: ['image', 'video'] });
  if (!asset) return;
  W.editSlides(W.selectedSlides().map((s) => s.id), (s) => ({ ...s, background: asset.type === 'video' ? { type: 'video', mediaId: asset.id, fit: 'cover', dim: 0.3, loop: true } : { type: 'image', mediaId: asset.id, fit: 'cover', dim: 0.3 } }));
}
async function applyTheme(all: boolean) {
  const theme = await pickTheme(all ? t('Apply a theme to every slide') : t('Apply a theme to the selected slides'), presentationDoc.get()?.themeId ?? null);
  if (theme) W.themeSlides(theme, all);
}
const opened = async (page: 'songs' | 'services', work: Promise<{ ids: string[] } | null>) => { const r = await work; if (r?.ids[0]) await go(page, r.ids[0]); };

export const commands = {
  newPresentation: cmd(() => t('New presentation…'), () => openDialog({ type: 'new-presentation' }), { keys: ['Ctrl+N'] }),
  newService: cmd(() => t('New service…'), () => goWith('services', 'new')),
  newSong: cmd(() => t('New song'), () => go('songs', 'new')),
  open: cmd(() => t('Open…'), () => openDialog({ type: 'open' }), { keys: ['Ctrl+O'] }),
  save: cmd(() => t('Save'), save, { keys: ['Ctrl+S'], enabled: () => !!activeGuard() || (store()?.use.getState().status ?? 'saved') !== 'saved' }),
  importPresentation: cmd(() => t('Presentation (.Graceland, PDF, PowerPoint)…'), importDocument),
  importSongs: cmd(() => t('Songs (text, OpenLyrics, OpenLP)…'), () => opened('songs', importDocs(api.songs.import))),
  importService: cmd(() => t('Service…'), () => opened('services', importDocs(api.services.import))),
  importTheme: cmd(() => t('Theme…'), async () => { if (await importDocs(api.themes.import)) await go('templates'); }),
  exportPresentation: cmd(() => t('Presentation…'), async () => { if (await presentationDoc.flush()) await exported(api.presentations.export(presentationDoc.get()!.id)); }, { enabled: () => !!presentationDoc.get() }),
  exportService: cmd(() => t('Service…'), async () => { if (await serviceDoc.flush()) await exported(api.services.export(serviceDoc.get()!.id)); }, { enabled: () => !!serviceDoc.get() && onPage('services') }),
  exportSong: cmd(() => t('Song…'), () => exported(api.songs.export([useNav.getState().ids.songs!])), { enabled: () => onPage('songs') && !!useNav.getState().ids.songs && useNav.getState().ids.songs !== 'new' }),
  exportTheme: cmd(() => t('Theme…'), () => exported(api.themes.export(useNav.getState().ids.templates!)), { enabled: () => onPage('templates') && !!useNav.getState().ids.templates }),
  quit: cmd(() => (useData.getState().info?.platform === 'darwin' ? t('Quit Graceland') : t('Exit')), () => api.app.quit(), { keys: ['Ctrl+Q'] }),

  undo: cmd(() => t('Undo'), () => store()?.undo(), { keys: ['Ctrl+Z'], enabled: () => !!store()?.use.getState().past.length }),
  redo: cmd(() => t('Redo'), () => store()?.redo(), { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], enabled: () => !!store()?.use.getState().future.length }),
  cut: cmd(() => t('Cut'), W.cut, { keys: ['Ctrl+X'], enabled: () => docOpen() && slidesHere() }),
  copy: cmd(() => t('Copy'), W.copy, { keys: ['Ctrl+C'], enabled: slidesHere }),
  paste: cmd(() => t('Paste'), W.paste, { keys: ['Ctrl+V'], enabled: () => docOpen() && !!ws().clipboard }),
  duplicate: cmd(() => t('Duplicate'), W.duplicate, { keys: ['Ctrl+D'], enabled: () => docOpen() && slidesHere() }),
  remove: cmd(() => (element() ? t('Delete object') : t('Delete slide')), W.remove, { keys: ['Delete', 'Backspace'], enabled: () => docOpen() && slidesHere() }),
  selectAll: cmd(() => t('Select all slides'), W.selectAll, { keys: ['Ctrl+A'], enabled: slidesHere }),
  bringFront: cmd(() => t('Bring to front'), () => W.arrangeElement('front'), { keys: ['Ctrl+Shift+BracketRight'], enabled: element }),
  bringForward: cmd(() => t('Bring forward'), () => W.arrangeElement('forward'), { keys: ['Ctrl+BracketRight'], enabled: element }),
  sendBackward: cmd(() => t('Send backward'), () => W.arrangeElement('backward'), { keys: ['Ctrl+BracketLeft'], enabled: element }),
  sendBack: cmd(() => t('Send to back'), () => W.arrangeElement('back'), { keys: ['Ctrl+Shift+BracketLeft'], enabled: element }),

  viewGrid: cmd(() => t('Slide grid'), () => W.useWorkspace.setState({ mode: 'grid', elements: [], editingText: null }), { keys: ['Ctrl+1'], enabled: slidesHere, checked: () => ws().mode === 'grid' }),
  viewEdit: cmd(() => t('Edit slide'), () => W.useWorkspace.setState({ mode: 'edit' }), { keys: ['Ctrl+2'], enabled: () => docOpen() && slidesHere(), checked: () => ws().mode === 'edit' }),
  thumbsBigger: cmd(() => t('Larger thumbnails'), () => W.setThumb(ws().thumb + 40), { keys: ['Ctrl+Period'], enabled: () => slidesHere() && ws().thumb < 380 }),
  thumbsSmaller: cmd(() => t('Smaller thumbnails'), () => W.setThumb(ws().thumb - 40), { keys: ['Ctrl+Comma'], enabled: () => slidesHere() && ws().thumb > 140 }),
  inspector: cmd(() => t('Preview and inspector panel'), () => W.useWorkspace.setState((s) => ({ inspector: !s.inspector })), { keys: ['Ctrl+I'], enabled: () => onPage('workspace'), checked: () => ws().inspector }),
  sidebar: cmd(() => t('Sidebar labels'), () => useNav.setState((s) => ({ collapsed: !(s.collapsed ?? window.innerWidth < 1280) })), { keys: ['Ctrl+B'], checked: () => !(useNav.getState().collapsed ?? window.innerWidth < 1280) }),
  zoomIn: cmd(() => t('Zoom in'), () => api.app.zoom('in'), { keys: ['Ctrl+Equal'] }),
  zoomOut: cmd(() => t('Zoom out'), () => api.app.zoom('out'), { keys: ['Ctrl+Minus'] }),
  english: cmd(() => 'English', () => updateSettings({ language: 'en' }), { checked: () => useData.getState().settings.language === 'en' }),
  mongolian: cmd(() => 'Монгол', () => updateSettings({ language: 'mn' }), { checked: () => useData.getState().settings.language === 'mn' }),
  zoomReset: cmd(() => t('Actual size'), () => api.app.zoom('reset'), { keys: ['Ctrl+0'] }),

  newSlide: cmd(() => t('Slide'), () => W.addSlide(), { keys: ['Ctrl+M'], enabled: docOpen }),
  insertText: cmd(() => t('Text box'), W.insertText, { keys: ['Ctrl+T'], enabled: docOpen }),
  insertImage: cmd(() => t('Picture…'), () => insertPicked(['image'], t('Insert a picture')), { enabled: docOpen }),
  insertVideo: cmd(() => t('Video…'), () => insertPicked(['video'], t('Insert a video')), { enabled: docOpen }),
  insertRect: cmd(() => t('Rectangle'), () => W.insertShape('rect'), { enabled: docOpen }),
  insertEllipse: cmd(() => t('Ellipse'), () => W.insertShape('ellipse'), { enabled: docOpen }),
  insertLine: cmd(() => t('Line'), () => W.insertShape('line'), { enabled: docOpen }),
  insertLogo: cmd(() => t('Church logo'), W.insertLogo, { enabled: docOpen }),

  // Only where the slide it sends can be seen.
  goLive: cmd(() => (isLive() ? t('Send selected slide') : t('Go live')), () => W.sendSelected(), { action: 'goLive', enabled: () => onPage('workspace') && W.canSend() }),
  next: cmd(() => t('Next slide'), () => W.step(1), { action: 'next', enabled: () => isLive() || W.canSend() }),
  previous: cmd(() => t('Previous slide'), () => W.step(-1), { action: 'previous', enabled: () => isLive() || W.canSend() }),
  black: cmd(() => t('Black screen'), () => cover('black'), { action: 'black', enabled: showing, checked: () => live()?.screen === 'black' }),
  clear: cmd(() => t('Clear text'), () => cover('clear'), { action: 'clear', enabled: isLive, checked: () => live()?.screen === 'clear' }),
  logo: cmd(() => t('Show logo'), () => cover('logo'), { action: 'logo', enabled: showing, checked: () => live()?.screen === 'logo' }),
  restore: cmd(() => t('Restore slides'), restore, { action: 'restore', enabled: () => canRestore(live()) }),
  updateLive: cmd(() => t('Update live slides'), W.updateLive, { keys: ['Ctrl+U'], enabled: () => isLive() && !!ws().pending }),
  showLive: cmd(() => t('Show what is on air'), W.showLive, { keys: ['Ctrl+L'], enabled: isLive }),
  backToService: cmd(() => { const p = W.interrupted(); return p ? t('Back to {name}', { name: shownName(p.name) }) : t('Back to the service'); }, W.backToService, { keys: ['Ctrl+Shift+L'], enabled: () => !!W.interrupted() }),
  endLive: cmd(() => t('End live session…'), endLive, { enabled: showing }),
  themeAll: cmd(() => t('Apply theme to all slides…'), () => applyTheme(true), { enabled: docOpen }),
  themeSelected: cmd(() => t('Apply theme to selected slides…'), () => applyTheme(false), { enabled: () => docOpen() && slidesHere() }),

  mediaLibrary: cmd(() => t('Open media library'), () => go('media')),
  mediaImport: cmd(() => t('Import files…'), importMedia, { keys: ['Ctrl+Shift+I'] }),
  slideBackground: cmd(() => t('Set slide background…'), backgroundFromMedia, { enabled: () => docOpen() && slidesHere() }),
  playPause: cmd(() => (transport()?.playing ? t('Pause') : t('Play')), () => { const now = transport(); if (now) void send({ type: 'transport', patch: { playing: !now.playing } }); }, { keys: ['Ctrl+Space'], enabled: () => !!transport() }),
  mute: cmd(() => (transport()?.muted ? t('Unmute') : t('Mute')), () => { const now = transport(); if (now) void send({ type: 'transport', patch: { muted: !now.muted } }); }, { enabled: () => !!transport() }),

  message: cmd(() => t('Message to the congregation…'), () => openTool('message'), { keys: ['Ctrl+Shift+M'] }),
  messageClear: cmd(() => t('Take down message'), () => output(api.overlay.clearMessage()), { enabled: () => !!live()?.message }),
  countdown: cmd(() => t('Countdown for the congregation…'), () => openTool('countdown')),
  sermonTimer: cmd(() => t('Sermon timer…'), () => openTool('sermon')),
  musicChoose: cmd(() => t('Choose background music…'), chooseMusic),
  musicToggle: cmd(() => (useMusic.getState().state?.playing ? t('Pause the music') : t('Play the music')), music.toggle, { enabled: hasMusic }),
  musicNext: cmd(() => t('Next track'), music.next, { enabled: hasMusic }),
  musicFade: cmd(() => t('Fade the music out'), music.fadeOut, { enabled: () => !!useMusic.getState().state?.playing }),

  biblePassage: cmd(() => t('Go to a passage…'), () => goWith('bible', 'reference'), { keys: ['Ctrl+G'] }),
  bibleSearch: cmd(() => t('Search the Bible…'), () => goWith('bible', 'search'), { keys: ['Ctrl+Shift+F'] }),
  bibleHistory: cmd(() => t('Recent and favourite passages'), () => goWith('bible', 'saved')),
  bibleImport: cmd(() => t('Import a translation…'), async () => { if (await importTranslation()) await go('bible'); }),

  backupNow: cmd(() => t('Back up now'), () => once('backup', () => attempt(api.backup.create({ includeMedia: false }), t('Backup created. Media files are not included.')))),
  backups: cmd(() => t('Backup and restore'), () => go('settings', 'backup')),
  shortcutSettings: cmd(() => t('Customise live shortcuts'), () => go('settings', 'shortcuts')),
  networkSettings: cmd(() => t('Phones and livestream'), () => go('settings', 'network')),
  sharingSettings: cmd(() => t('Shared library'), () => go('settings', 'sharing')),
  syncNow: cmd(() => t('Sync the shared library now'), sharing.syncNow, { enabled: () => ['idle', 'unreachable'].includes(useSharing.getState().status?.state ?? 'off') }),
  settings: cmd(() => t('Settings'), () => go('settings')),

  outputToggle: cmd(() => (live()?.output.open ? t('Close audience window') : t('Open audience window')), () => output(live()?.output.open ? api.live.closeOutput() : api.live.openOutput())),
  outputFullscreen: cmd(() => t('Audience window full screen'), () => output(api.live.setFullscreen(!live()?.output.fullscreen)), { enabled: () => !!live()?.output.open, checked: () => !!live()?.output.fullscreen }),
  identify: cmd(() => t('Identify displays'), () => attempt(api.live.identifyDisplays())),
  displays: cmd(() => t('Audience display settings'), () => go('settings', 'output')),
  minimize: cmd(() => t('Minimise'), () => api.app.minimize()),
  fullscreen: cmd(() => t('Full screen'), () => api.app.toggleFullscreen(), { keys: ['F11'] }),

  guide: cmd(() => t('User guide'), () => attempt(api.app.openUserGuide()), { keys: ['F1'] }),
  shortcuts: cmd(() => t('Keyboard shortcuts'), () => openDialog({ type: 'shortcuts' }), { keys: ['Ctrl+Slash'] }),
  about: cmd(() => t('About Graceland'), () => go('settings', 'about')),
} satisfies Record<string, Command>;
export type CommandId = keyof typeof commands;

export async function importTranslation() {
  const added = await once('import', () => act(api.bible.importTranslation()));
  if (added) toast.success(t('{name} was added.', { name: added.name }));
  return added ?? null;
}

const KEY_NAMES: Record<string, string> = { Equal: '+', Minus: '-', Slash: '/', BracketLeft: '[', BracketRight: ']', Delete: 'Del' };
/** Keys are named as they are printed on the keyboard; the space bar has no print. */
export const describeKeys = (a: string): string => describeAccelerator(a).split(' + ').map((k) => (k === 'Space' ? t('Space') : (KEY_NAMES[k] ?? k))).join(' + ');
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
