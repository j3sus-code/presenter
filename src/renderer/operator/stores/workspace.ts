import { toast } from 'sonner';
import { create } from 'zustand';
import type { LiveState, Playlist } from '@shared/live';
import { applyThemeToSlide, separateTitle } from '@shared/generate';
import { newSlide, newTextElement, uid, type Presentation, type Slide, type SlideElement, type Theme } from '@shared/model';
import { act, api } from '@/lib/api';
import type { Area } from '@/lib/query';
import { themeFor, useData } from './data';
import { confirm } from './dialogs';
import { presentationDoc, serviceDoc } from './documents';
import { send, useLive } from './live';
import { go } from './nav';

type Rebuild = () => Promise<Playlist>;
export interface Run { playlist: Playlist; rebuild: Rebuild | null }
type Clipboard = { kind: 'slides'; slides: Slide[] } | { kind: 'elements'; elements: SlideElement[] } | null;

/** index is the last slide that was on air (shown), or else the selected one. */
export interface Place { id: string; name: string; index: number; slideId: string; count: number; shown: boolean }
const PLACE_KEY = 'service-place';
function storedPlace(): Place | null {
  try { return JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? 'null') as Place | null; } catch { return null; }
}

interface Workspace {
  /** 'doc' shows the open presentation (editable); 'run' shows generated slides (service, song, passage…). */
  loaded: 'none' | 'doc' | 'run';
  run: Run | null;
  /** Index of the selected (armed) slide. */
  cursor: number;
  /** Ids of all selected slides, for editing several at once. */
  selection: string[];
  mode: 'grid' | 'edit';
  elements: string[];
  editingText: string | null;
  thumb: number;
  inspector: boolean;
  clipboard: Clipboard;
  /** The service being run and how far it got, so an unplanned song or verse never loses the place. */
  place: Place | null;
  /** A newer version of what is on air, waiting for the operator to send it. */
  pending: Playlist | null;
}
export const useWorkspace = create<Workspace>(() => ({
  loaded: 'none', run: null, cursor: 0, selection: [], mode: 'grid', elements: [], editingText: null,
  thumb: Number(localStorage.getItem('thumb')) || 220, inspector: true, clipboard: null, pending: null, place: storedPlace(),
}));
const ws = useWorkspace.getState;
const set = useWorkspace.setState;
export const setThumb = (thumb: number): void => { const t = Math.min(380, Math.max(140, thumb)); localStorage.setItem('thumb', String(t)); set({ thumb: t }); };

/* ---------- Playlists ---------- */

const docPlaylists = new WeakMap<Presentation, Playlist>();
export function playlistOf(doc: Presentation): Playlist {
  let p = docPlaylists.get(doc);
  if (!p) {
    p = { source: { type: 'presentation', id: doc.id }, title: doc.name, width: doc.width, height: doc.height, groups: [{ id: doc.id, title: doc.name, kind: 'presentation', segment: null, notes: '', start: 0, count: Math.max(1, doc.slides.length) }], slides: doc.slides, warnings: [] };
    docPlaylists.set(doc, p);
  }
  return p;
}
export function currentPlaylist(): Playlist | null {
  const { loaded, run } = ws();
  if (loaded === 'doc') { const doc = presentationDoc.get(); return doc && playlistOf(doc); }
  return loaded === 'run' ? (run?.playlist ?? null) : null;
}
export function usePlaylist(): Playlist | null {
  const loaded = useWorkspace((s) => s.loaded);
  const run = useWorkspace((s) => s.run);
  const doc = presentationDoc.use((s) => s.doc);
  return loaded === 'doc' ? doc && playlistOf(doc) : loaded === 'run' ? (run?.playlist ?? null) : null;
}

export const sameSource = (a: Playlist | null | undefined, b: Playlist | null | undefined): boolean => !!a && !!b && a.source.type === b.source.type && a.source.id === b.source.id;
/** Where the on-air slide sits in the given playlist, or -1. */
export function liveIndexIn(playlist: Playlist | null, live: LiveState | null): number {
  if (!playlist || !live?.live || !sameSource(playlist, live.playlist)) return -1;
  const id = live.playlist!.slides[live.index]?.id;
  return playlist.slides[live.index]?.id === id ? live.index : playlist.slides.findIndex((s) => s.id === id);
}

/* ---------- Loading ---------- */

const reset = { cursor: 0, selection: [], elements: [], editingText: null };

export async function openPresentation(id: string, mode: 'grid' | 'edit' = 'grid'): Promise<boolean> {
  if (presentationDoc.get()?.id !== id) {
    if (!(await presentationDoc.flush()) && !(await confirm({ title: 'Open without saving?', body: `"${presentationDoc.get()?.name}" could not be saved: ${presentationDoc.use.getState().error}\n\nOpening another presentation will lose its latest changes.`, confirm: 'Open anyway', danger: true }))) return false;
    const doc = await act(api.presentations.get(id));
    if (!doc) return false;
    presentationDoc.open(doc);
  }
  if (!(await go('workspace'))) return false;
  const live = useLive.getState().state;
  const at = liveIndexIn(playlistOf(presentationDoc.get()!), live);
  set({ loaded: 'doc', run: null, ...reset, cursor: Math.max(0, at), mode });
  return true;
}

export async function loadRun(rebuild: Rebuild, goLive = false): Promise<boolean> {
  const playlist = await act(rebuild());
  if (!playlist || !(await go('workspace'))) return false;
  set({ loaded: 'run', run: { playlist, rebuild }, ...reset, mode: 'grid' });
  if (goLive) await sendSelected();
  return true;
}
/** Starting the service that is already being run continues it; otherwise it begins at the top. */
export async function loadService(id: string): Promise<boolean> {
  const { place } = ws();
  if (useLive.getState().state?.live && place?.id === id && place.shown) return backToService();
  if (!(await serviceDoc.flush())) return false;
  if (!(await loadRun(() => api.services.toPlaylist(id)))) return false;
  notePlace(currentPlaylist(), 0, false);
  return true;
}

function notePlace(p: Playlist | null, index: number, shown: boolean): void {
  if (p?.source.type !== 'service') return;
  set({ place: { id: p.source.id, name: p.title, index, slideId: p.slides[index]?.id ?? '', count: p.slides.length, shown } });
}
/** The slide the service continues with: the one after the last shown, or the selected one if nothing was shown yet. */
export const placeIndex = (p: Place): number => (p.shown ? Math.min(p.index + 1, p.count - 1) : p.index);
/** The service to go back to, when something else is in the workspace. */
export function useInterrupted(): Place | null {
  const place = useWorkspace((s) => s.place);
  const playlist = usePlaylist();
  return place && !(playlist?.source.type === 'service' && playlist.source.id === place.id) ? place : null;
}
export const interrupted = (): Place | null => { const { place } = ws(); const s = currentPlaylist()?.source; return place && !(s?.type === 'service' && s.id === place.id) ? place : null; };

/** Puts the interrupted service back with its next slide selected. Nothing is sent. */
export async function backToService(): Promise<boolean> {
  const { place } = ws();
  if (!place) return false;
  const rebuild = () => api.services.toPlaylist(place.id);
  const live = useLive.getState().state;
  const onAir = live?.live && live.playlist?.source.type === 'service' && live.playlist.source.id === place.id ? live.playlist : null;
  const playlist = onAir ?? (await act(rebuild()));
  if (!playlist) { set({ place: null }); return false; }
  if (!(await go('workspace'))) return false;
  const last = playlist.slides.length - 1;
  const found = playlist.slides.findIndex((s) => s.id === place.slideId);
  const at = found >= 0 ? found : Math.min(place.index, last);
  const cursor = Math.min(at + (place.shown ? 1 : 0), last);
  set({ loaded: 'run', run: { playlist, rebuild }, ...reset, mode: 'grid', cursor, place: { ...place, index: at, count: last + 1 } });
  return true;
}

/** Brings what is on air back into the workspace, from wherever the operator is. */
export async function showLive(): Promise<void> {
  const live = useLive.getState().state;
  if (!live?.live || !live.playlist) return;
  if (sameSource(currentPlaylist(), live.playlist)) { await go('workspace'); return; }
  if (live.playlist.source.type === 'presentation' && await openPresentation(live.playlist.source.id)) return;
  if (await go('workspace')) set({ loaded: 'run', run: { playlist: live.playlist, rebuild: liveRebuild }, ...reset, mode: 'grid', cursor: following(live) });
}
export const unload = (): void => set({ loaded: 'none', run: null, ...reset });

/* ---------- Selection ---------- */

export function select(index: number, how: 'one' | 'toggle' | 'range' = 'one'): void {
  const slides = currentPlaylist()?.slides ?? [];
  const slide = slides[index];
  if (!slide) return;
  const s = ws();
  const anchor = s.cursor;
  if (how === 'range') set({ selection: slides.slice(Math.min(anchor, index), Math.max(anchor, index) + 1).map((x) => x.id) });
  else if (how === 'toggle') {
    const base = s.selection.length ? s.selection : slides[anchor] ? [slides[anchor].id] : [];
    const next = base.includes(slide.id) ? base.filter((x) => x !== slide.id) : [...base, slide.id];
    if (next.length) set({ selection: next, cursor: next.includes(slide.id) ? index : slides.findIndex((x) => x.id === next.at(-1)), elements: [], editingText: null });
  } else set({ cursor: index, selection: [slide.id], elements: [], editingText: null });
}
export const selectAll = (): void => set({ selection: (currentPlaylist()?.slides ?? []).map((s) => s.id) });
/** Slides an edit applies to, in document order. */
export function selectedSlides(): Slide[] {
  const slides = currentPlaylist()?.slides ?? [];
  const { selection, cursor } = ws();
  const many = slides.filter((s) => selection.includes(s.id));
  return many.length ? many : slides[cursor] ? [slides[cursor]] : [];
}

/* ---------- Live ---------- */

/** The exact playlist object last sent, so moving within it needs only an index. */
let sent: Playlist | null = null;
let liveRebuild: Rebuild | null = null;

export const canSend = (): boolean => !!currentPlaylist()?.slides[ws().cursor];
export async function sendSelected(index = ws().cursor): Promise<void> {
  const playlist = currentPlaylist();
  if (!playlist?.slides[index]) return;
  const live = useLive.getState().state;
  const same = live?.live && sent === playlist && sameSource(playlist, live.playlist) && live.screen === 'slides';
  if (!same) {
    sent = playlist;
    liveRebuild = ws().loaded === 'run' ? (ws().run?.rebuild ?? null) : null;
  }
  const next = await send(same ? { type: 'select', index } : { type: 'goLive', playlist, index });
  if (!next && !same) sent = null;
  if (next) set({ pending: null });
}

/** Live: advances the audience. Not live: moves the selection, to rehearse the order. */
export function step(delta: 1 | -1): void {
  if (useLive.getState().state?.live) { void send({ type: delta > 0 ? 'next' : 'previous' }); return; }
  const n = currentPlaylist()?.slides.length ?? 0;
  const to = ws().cursor + delta;
  if (to >= 0 && to < n) select(to);
}

const following = (live: LiveState): number => Math.min(live.index + 1, (live.playlist?.slides.length ?? 1) - 1);

/** Compares only what the congregation can see: ids and operator notes are ignored. Keys are sorted, because validation in main reorders them. */
const fingerprint = (p: Playlist): string => JSON.stringify([p.width, p.height, p.slides], (_k, v: unknown) =>
  (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id' && k !== 'notes').sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Generated slides get new ids each time. Keeping the id of an unchanged slide keeps the live position. */
function carryIds(from: Playlist, to: Playlist): Playlist {
  const slides = [...to.slides];
  const key = (s: Slide) => JSON.stringify([s.label, s.elements.map((e) => (e.type === 'text' ? e.text : e.type))]);
  for (const g of to.groups) {
    const old = from.groups.find((x) => x.id === g.id) ?? (from.groups.length === to.groups.length ? from.groups[to.groups.indexOf(g)] : undefined);
    if (!old) continue;
    const pool = from.slides.slice(old.start, old.start + old.count);
    for (let i = g.start; i < g.start + g.count; i++) {
      const slide = slides[i];
      if (!slide) continue;
      const at = pool.findIndex((s) => key(s) === key(slide));
      const match = at >= 0 ? pool.splice(at, 1)[0] : undefined;
      if (match) slides[i] = { ...slide, id: match.id };
    }
  }
  return { ...to, slides };
}

const relevant: Record<Playlist['source']['type'], Area[]> = {
  presentation: ['presentations'], song: ['songs', 'themes', 'settings'], service: ['services', 'songs', 'presentations', 'announcements', 'themes', 'settings'], bible: ['themes'], announcement: ['announcements', 'themes'], media: [],
};
async function latestOf(playlist: Playlist): Promise<Playlist | null> {
  const { type, id } = playlist.source;
  if (type === 'presentation') { const doc = presentationDoc.get(); return doc?.id === id ? playlistOf(doc) : api.presentations.toPlaylist(id); }
  if (liveRebuild) return liveRebuild();
  if (type === 'service') return api.services.toPlaylist(id);
  if (type === 'song') return api.songs.toPlaylist(id, null);
  return null;
}
let staleTimer: ReturnType<typeof setTimeout> | undefined;
function checkPending(): void {
  clearTimeout(staleTimer);
  staleTimer = setTimeout(() => void (async () => {
    const live = useLive.getState().state;
    if (!live?.live || !live.playlist) { set({ pending: null }); return; }
    try {
      const latest = await latestOf(live.playlist);
      const changed = latest?.slides.length && fingerprint(latest) !== fingerprint(live.playlist);
      set({ pending: changed ? carryIds(live.playlist, latest) : null });
    } catch { set({ pending: null }); /* The source was deleted: what is on air stays as it is. */ }
  })(), 350);
}
export async function updateLive(): Promise<void> {
  const { pending, loaded, run } = ws();
  if (!pending) return;
  const next = await send({ type: 'update', playlist: pending });
  if (!next) return;
  sent = pending;
  set({ pending: null, ...(loaded === 'run' && run && sameSource(run.playlist, pending) ? { run: { ...run, playlist: pending } } : {}) });
}

export function startWorkspace(): void {
  let lastIndex = -1;
  let lastPlaylist: Playlist | null = null;
  const follow = (live: LiveState | null) => {
    if (!live?.live) { lastIndex = -1; return; }
    const moved = live.index !== lastIndex || !sameSource(live.playlist, lastPlaylist);
    lastIndex = live.index;
    lastPlaylist = live.playlist;
    if (!moved || ws().mode === 'edit') return;
    const playlist = currentPlaylist();
    const at = liveIndexIn(playlist, live);
    if (playlist && at >= 0) select(Math.min(at + 1, playlist.slides.length - 1));
  };
  useLive.subscribe((s, p) => {
    if (s.state === p.state) return;
    follow(s.state);
    if (s.state?.live !== p.state?.live || !sameSource(s.state?.playlist, p.state?.playlist)) checkPending();
  });
  presentationDoc.use.subscribe((s, p) => {
    if (s.doc === p.doc) return;
    if (sameSource(s.doc && playlistOf(s.doc), useLive.getState().state?.playlist)) checkPending();
    const n = s.doc?.slides.length ?? 0;
    if (ws().loaded === 'doc' && ws().cursor >= n) set({ cursor: Math.max(0, n - 1) });
  });
  useLive.subscribe(({ state: s }, { state: p }) => { if (s !== p && s?.live && s.playlist?.source.type === 'service' && (s.index !== p?.index || s.playlist !== p?.playlist || !p?.live)) notePlace(s.playlist, s.index, true); });
  useWorkspace.subscribe((s, p) => {
    if (s.place !== p.place) sessionStorage.setItem(PLACE_KEY, JSON.stringify(s.place));
    // Until something has been shown, the place is simply the selected slide.
    if (s.cursor !== p.cursor && s.loaded === 'run' && s.run && s.place && !s.place.shown && s.run.playlist.source.id === s.place.id) notePlace(s.run.playlist, s.cursor, false);
  });
  const first = useLive.getState().state;
  if (first?.live) notePlace(first.playlist, first.index, true);
  api.on('data.changed', ({ areas }) => {
    const live = useLive.getState().state;
    if (live?.live && live.playlist && areas.some((a) => relevant[live.playlist!.source.type].includes(a))) checkPending();
    // A loaded run that is not on air simply follows its source; one on air waits for "Update live".
    const { loaded, run } = ws();
    if (loaded === 'run' && run?.rebuild && !(live?.live && sameSource(run.playlist, live.playlist)) && areas.some((a) => relevant[run.playlist.source.type].includes(a))) {
      run.rebuild().then((fresh) => {
        if (ws().run !== run || fingerprint(fresh) === fingerprint(run.playlist)) return;
        set((s) => ({ run: { ...run, playlist: carryIds(run.playlist, fresh) }, cursor: Math.min(s.cursor, fresh.slides.length - 1) }));
      }, () => undefined);
    }
  });
  if (useLive.getState().state?.live) void showLive();
}

/* ---------- Editing the open presentation ---------- */

export const editing = (): boolean => ws().loaded === 'doc' && !!presentationDoc.get();

export function editSlides(ids: string[], change: (s: Slide) => Slide, key?: string): void {
  presentationDoc.edit((d) => ({ ...d, slides: d.slides.map((s) => (ids.includes(s.id) ? change(s) : s)) }), key && `${key}:${ids.join()}`);
}
export function editElements(slideId: string, ids: string[], change: (e: SlideElement) => SlideElement, key?: string): void {
  editSlides([slideId], (s) => ({ ...s, elements: s.elements.map((e) => (ids.includes(e.id) ? change(e) : e)) }), key && `${key}:${ids.join()}`);
}

export type Layout = 'title' | 'title-body' | 'body' | 'blank';
export const layouts: [Layout, string][] = [['title-body', 'Title and text'], ['title', 'Title'], ['body', 'Text'], ['blank', 'Blank']];
const docTheme = (): Theme | null => themeFor('general', presentationDoc.get()?.themeId);

function insertSlides(slides: Slide[]): void {
  const doc = presentationDoc.get();
  if (!doc || !slides.length) return;
  const at = doc.slides.length ? Math.min(ws().cursor, doc.slides.length - 1) + 1 : 0;
  presentationDoc.edit((d) => ({ ...d, slides: [...d.slides.slice(0, at), ...slides, ...d.slides.slice(at)] }));
  set({ cursor: at, selection: slides.map((s) => s.id), elements: [], editingText: null });
}
export function addSlide(layout: Layout = 'title-body'): void {
  const theme = docTheme();
  const slide = newSlide(theme);
  const { settings, media } = useData.getState();
  const own = media.find((m) => m.id === settings.defaultBackgroundMediaId && m.type !== 'audio');
  if (own) slide.background = own.type === 'video' ? { type: 'video', mediaId: own.id, fit: 'cover', dim: 0.35, loop: true } : { type: 'image', mediaId: own.id, fit: 'cover', dim: 0.35 };
  if (theme && (layout === 'title' || layout === 'title-body')) slide.elements.push(newTextElement('', theme.title, 'title'));
  if (theme && (layout === 'body' || layout === 'title-body')) slide.elements.push(newTextElement('', theme.body, 'body'));
  insertSlides([theme ? separateTitle(slide, theme) : slide]);
}
const copyOf = <T extends Slide | SlideElement>(x: T): T => ({ ...structuredClone(x), id: uid() });
const copySlide = (s: Slide): Slide => ({ ...copyOf(s), elements: s.elements.map(copyOf) });
export function addMediaSlide(asset: { id: string; type: 'image' | 'video' | 'audio'; name: string }): void {
  const doc = presentationDoc.get();
  if (!doc) return;
  const slide = { ...newSlide(docTheme(), asset.name), background: { type: 'solid', color: '#000000' } as const };
  slide.elements = [mediaElement(asset, { x: 0, y: 0, width: doc.width, height: doc.height })];
  if (ws().loaded === 'doc') insertSlides([slide]);
  else presentationDoc.edit((d) => ({ ...d, slides: [...d.slides, slide] }));
}
export function deleteSlides(): void {
  const ids = selectedSlides().map((s) => s.id);
  const doc = presentationDoc.get();
  if (!doc || !ids.length) return;
  const at = doc.slides.findIndex((s) => ids.includes(s.id));
  presentationDoc.edit((d) => ({ ...d, slides: d.slides.filter((s) => !ids.includes(s.id)) }));
  const left = presentationDoc.get()!.slides;
  const cursor = Math.min(at, Math.max(0, left.length - 1));
  set({ cursor, selection: left[cursor] ? [left[cursor].id] : [], elements: [], editingText: null });
}
/** Moves the selected slides so that they land where `overId` is now. */
export function moveSlides(activeId: string, overId: string): void {
  const picked = ws().selection.includes(activeId) ? ws().selection : [activeId];
  presentationDoc.edit((d) => {
    const from = d.slides.findIndex((s) => s.id === activeId);
    const to = d.slides.findIndex((s) => s.id === overId);
    if (from < 0 || to < 0 || picked.includes(overId)) return d;
    const moving = d.slides.filter((s) => picked.includes(s.id));
    const rest = d.slides.filter((s) => !picked.includes(s.id));
    const at = rest.findIndex((s) => s.id === overId) + (to > from ? 1 : 0);
    return { ...d, slides: [...rest.slice(0, at), ...moving, ...rest.slice(at)] };
  });
  set({ cursor: Math.max(0, presentationDoc.get()!.slides.findIndex((s) => s.id === activeId)) });
}
export function themeSlides(theme: Theme, all: boolean): void {
  const ids = selectedSlides().map((s) => s.id);
  presentationDoc.edit((d) => ({ ...d, themeId: all ? theme.id : d.themeId, slides: d.slides.map((s) => (all || ids.includes(s.id) ? applyThemeToSlide(s, theme) : s)) }));
}

export function mediaElement(asset: { id: string; type: 'image' | 'video' | 'audio' }, box: { x: number; y: number; width: number; height: number }): SlideElement {
  const base = { id: uid(), ...box, rotation: 0, opacity: 1, role: 'content' as const, mediaId: asset.id, fit: 'contain' as const };
  return asset.type === 'image' ? { type: 'image', ...base, radius: 0 } : { type: 'video', ...base, loop: false, muted: false };
}
export function currentSlide(): Slide | null { return currentPlaylist()?.slides[ws().cursor] ?? null; }
export function addElement(make: (stage: { width: number; height: number }, theme: Theme | null) => SlideElement, type = false): void {
  const doc = presentationDoc.get();
  if (!doc || !editing()) return;
  if (!doc.slides.length) addSlide('blank');
  const slide = currentSlide();
  if (!slide) return;
  const el = make(doc, docTheme());
  editSlides([slide.id], (s) => ({ ...s, elements: [...s.elements, el] }));
  set({ mode: 'edit', elements: [el.id], editingText: type ? el.id : null });
}
export const insertText = (): void => addElement((st, theme) => {
  const style = theme?.body.style;
  return newTextElement('', { box: { x: st.width * 0.2, y: st.height * 0.4, width: st.width * 0.6, height: st.height * 0.2 }, style: style ?? themeFor('general')!.body.style }, 'body');
}, true);
export const insertShape = (shape: 'rect' | 'ellipse' | 'line'): void => addElement((st) => ({
  type: 'shape', id: uid(), shape, x: st.width * 0.35, y: st.height * 0.35, width: st.width * 0.3, height: shape === 'line' ? 40 : st.height * 0.3, rotation: 0, opacity: 1, role: 'content',
  fill: '#FFFFFF33', stroke: '#FFFFFF', strokeWidth: shape === 'line' ? 6 : 0, radius: 0,
}));
export function insertMedia(asset: { id: string; type: 'image' | 'video' | 'audio'; width: number | null; height: number | null }, logo = false): void {
  addElement((st) => {
    const ratio = (asset.width ?? 16) / (asset.height ?? 9);
    const maxW = st.width * (logo ? 0.14 : 0.6);
    const maxH = st.height * (logo ? 0.14 : 0.6);
    const width = Math.round(Math.min(maxW, maxH * ratio));
    const height = Math.round(width / ratio);
    const at = logo ? { x: Math.round(st.width * 0.95 - width), y: Math.round(st.height * 0.05) } : { x: Math.round((st.width - width) / 2), y: Math.round((st.height - height) / 2) };
    return { ...mediaElement(asset, { ...at, width, height }), role: logo ? 'logo' : 'content' };
  });
}
export function insertLogo(): void {
  const { settings, media } = useData.getState();
  const logo = media.find((m) => m.id === settings.logoMediaId);
  if (logo) insertMedia(logo, true);
  else { toast.info('Choose the church logo in Settings first.'); void go('settings', 'general'); }
}
export function removeElements(): void {
  const slide = currentSlide();
  const ids = ws().elements;
  if (!slide || !ids.length) return;
  editSlides([slide.id], (s) => ({ ...s, elements: s.elements.filter((e) => !ids.includes(e.id)) }));
  set({ elements: [], editingText: null });
}
export function arrangeElement(where: 'front' | 'forward' | 'backward' | 'back'): void {
  const slide = currentSlide();
  const id = ws().elements[0];
  if (!slide || !id) return;
  editSlides([slide.id], (s) => {
    const from = s.elements.findIndex((e) => e.id === id);
    const rest = s.elements.filter((e) => e.id !== id);
    const to = { front: rest.length, back: 0, forward: Math.min(rest.length, from + 1), backward: Math.max(0, from - 1) }[where];
    return from < 0 || to === from ? s : { ...s, elements: [...rest.slice(0, to), s.elements[from]!, ...rest.slice(to)] };
  });
}

/* ---------- Clipboard: acts on elements when some are selected, otherwise on slides ---------- */

const hasElements = () => ws().mode === 'edit' && ws().elements.length > 0;
export function copy(): void {
  const slide = currentSlide();
  if (hasElements() && slide) set({ clipboard: { kind: 'elements', elements: slide.elements.filter((e) => ws().elements.includes(e.id)) } });
  else if (selectedSlides().length) set({ clipboard: { kind: 'slides', slides: selectedSlides() } });
}
export function remove(): void { if (!editing()) return; if (hasElements()) removeElements(); else deleteSlides(); }
export function cut(): void { if (!editing()) return; copy(); remove(); }
function addElements(elements: SlideElement[]): void {
  const slide = currentSlide();
  if (!slide) return;
  const copies = elements.map((e) => ({ ...copyOf(e), x: e.x + 40, y: e.y + 40 }));
  editSlides([slide.id], (s) => ({ ...s, elements: [...s.elements, ...copies] }));
  set({ elements: copies.map((e) => e.id), mode: 'edit' });
}
export function paste(): void {
  const { clipboard } = ws();
  if (!editing() || !clipboard) return;
  if (clipboard.kind === 'slides') insertSlides(clipboard.slides.map(copySlide));
  else addElements(clipboard.elements);
}
export function duplicate(): void {
  if (!editing()) return;
  const slide = currentSlide();
  if (hasElements() && slide) { addElements(slide.elements.filter((e) => ws().elements.includes(e.id))); return; }
  const picked = selectedSlides();
  const all = currentPlaylist()?.slides ?? [];
  const lastPicked = picked.at(-1);
  if (lastPicked) set({ cursor: all.indexOf(lastPicked) });
  insertSlides(picked.map(copySlide));
}
