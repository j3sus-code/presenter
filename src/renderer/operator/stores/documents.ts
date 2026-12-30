/** Autosaved documents with undo. They live outside React, so leaving a page never drops an edit. */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { Presentation, Service } from '@shared/model';
import { toast } from 'sonner';
import { t } from '@shared/i18n';
import { api, errorText } from '@/lib/api';

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';
interface DocState<T> { doc: T | null; past: T[]; future: T[]; status: SaveStatus; error: string | null }
export interface DocStore<T> {
  use: UseBoundStore<StoreApi<DocState<T>>>;
  get: () => T | null;
  open: (doc: T) => void;
  close: () => void;
  /** Edits sharing a key and made in quick succession undo as one step. */
  edit: (change: (doc: T) => T, key?: string) => void;
  undo: () => void;
  redo: () => void;
  /** Writes pending edits now. False when they could not be saved. */
  flush: () => Promise<boolean>;
  /** Something outside this window changed the document: takes it over when nothing here is unsaved. 'kept' = an edit here stands in the way. */
  refresh: (fetch: (id: string) => Promise<T>) => Promise<'same' | 'taken' | 'kept'>;
}

/** Content only: key order and the time of saving do not count. */
export const contentOf = (doc: unknown): string => JSON.stringify(doc, (k, v: unknown) => (k === 'updatedAt' || k === 'favorite' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

const AUTOSAVE_MS = 700;
const COALESCE_MS = 900;

function createDocStore<T extends { id: string; updatedAt: string }>(save: (doc: T) => Promise<T>): DocStore<T> {
  const use = create<DocState<T>>(() => ({ doc: null, past: [], future: [], status: 'saved', error: null }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = { key: '', at: 0 };
  let running: Promise<boolean> | null = null;
  /** What this window last stored or read, to tell its own echo from a change made elsewhere. */
  let known = '';

  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void flush(), AUTOSAVE_MS); };
  const write = async (): Promise<boolean> => {
    for (;;) {
      const doc = use.getState().doc;
      if (!doc) return true;
      use.setState({ status: 'saving' });
      known = contentOf(doc);
      try { await save(doc); } catch (e) {
        if (use.getState().doc?.id === doc.id) use.setState({ status: 'error', error: errorText(e) });
        return false;
      }
      if (use.getState().doc === doc) { use.setState({ status: 'saved', error: null }); return true; }
    }
  };
  const flush = async (): Promise<boolean> => {
    clearTimeout(timer);
    if (running) return running;
    if (use.getState().status === 'saved') return true;
    running = write().finally(() => { running = null; });
    return running;
  };
  const replace = (from: 'past' | 'future') => {
    const s = use.getState();
    const target = s[from].at(-1);
    if (!target || !s.doc) return;
    const other = from === 'past' ? 'future' : 'past';
    use.setState({ ...s, doc: target, [from]: s[from].slice(0, -1), [other]: [...s[other], s.doc], status: 'unsaved' });
    last = { key: '', at: 0 };
    schedule();
  };
  return {
    use, get: () => use.getState().doc, flush,
    open: (doc) => { clearTimeout(timer); known = contentOf(doc); last = { key: '', at: 0 }; use.setState({ doc, past: [], future: [], status: 'saved', error: null }); },
    close: () => { clearTimeout(timer); use.setState({ doc: null, past: [], future: [], status: 'saved', error: null }); },
    edit: (change, key = '') => {
      const s = use.getState();
      if (!s.doc) return;
      const doc = change(s.doc);
      if (doc === s.doc) return;
      const now = Date.now();
      const merge = key !== '' && key === last.key && (now - last.at < COALESCE_MS || key.startsWith('drag:'));
      last = { key, at: now };
      use.setState({ doc, past: merge ? s.past : [...s.past.slice(-99), s.doc], future: [], status: 'unsaved' });
      schedule();
    },
    refresh: async (fetch) => {
      const id = use.getState().doc?.id;
      if (!id) return 'same';
      const fresh = await fetch(id).catch(() => null);
      const s = use.getState();
      if (!fresh || s.doc?.id !== id) return 'same';
      const text = contentOf(fresh);
      // The time of the stored version goes along: saving names it, so that a version from another computer is never replaced unseen.
      if (text === contentOf(s.doc)) { s.doc.updatedAt = fresh.updatedAt; return 'same'; }
      if (text === known) return 'same';
      known = text;
      if (s.status !== 'saved') return 'kept';
      last = { key: '', at: 0 };
      use.setState({ doc: fresh, past: [], future: [], status: 'saved', error: null });
      return 'taken';
    },
    undo: () => replace('past'),
    redo: () => replace('future'),
  };
}

export const presentationDoc = createDocStore<Presentation>((d) => api.presentations.save(d));
export const serviceDoc = createDocStore<Service>((d) => api.services.save(d));

/** Follows changes that arrive from the shared library, a restore or another part of the program. */
export function startDocuments(): void {
  const say = (r: 'same' | 'taken' | 'kept') => { if (r === 'kept') toast.info(changedElsewhere()); };
  api.on('data.changed', ({ areas }) => {
    if (areas.includes('presentations')) void presentationDoc.refresh((id) => api.presentations.get(id)).then(say);
    if (areas.includes('services')) void serviceDoc.refresh((id) => api.services.get(id)).then(say);
  });
}
export const changedElsewhere = (): string => t('This was also changed on another computer. Both versions are kept.');
