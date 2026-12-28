/** Autosaved documents with undo. They live outside React, so leaving a page never drops an edit. */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { Presentation, Service } from '@shared/model';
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
}

const AUTOSAVE_MS = 700;
const COALESCE_MS = 900;

function createDocStore<T extends { id: string }>(save: (doc: T) => Promise<T>): DocStore<T> {
  const use = create<DocState<T>>(() => ({ doc: null, past: [], future: [], status: 'saved', error: null }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = { key: '', at: 0 };
  let running: Promise<boolean> | null = null;

  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void flush(), AUTOSAVE_MS); };
  const write = async (): Promise<boolean> => {
    for (;;) {
      const doc = use.getState().doc;
      if (!doc) return true;
      use.setState({ status: 'saving' });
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
    open: (doc) => { clearTimeout(timer); last = { key: '', at: 0 }; use.setState({ doc, past: [], future: [], status: 'saved', error: null }); },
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
    undo: () => replace('past'),
    redo: () => replace('future'),
  };
}

export const presentationDoc = createDocStore<Presentation>((d) => api.presentations.save(d));
export const serviceDoc = createDocStore<Service>((d) => api.services.save(d));
