import { useEffect, useRef, useState } from 'react';
import { useGuard } from '@/stores/nav';

/** An editable copy with an explicit Save. Outside changes are taken over only while nothing has been typed. */
export function useDraft<T>(source: T, name: (d: T) => string, save: (d: T) => Promise<T | undefined>) {
  const [seen, setSeen] = useState(source);
  const [base, setBase] = useState(source);
  const [draft, setDraft] = useState(source);
  const [saving, setSaving] = useState(false);
  if (source !== seen) {
    setSeen(source);
    if (draft === base) { setBase(source); setDraft(source); }
  }
  const dirty = draft !== base;
  const current = useRef(draft);
  useEffect(() => { current.current = draft; }, [draft]);
  /** Resolves to the saved document, or undefined when saving failed. */
  const commit = async (): Promise<T | undefined> => {
    const sent = current.current;
    if (sent === base) return sent;
    setSaving(true);
    const saved = await save(sent);
    setSaving(false);
    if (saved === undefined) return undefined;
    setBase(saved);
    setDraft((d) => (d === sent ? saved : d));
    return saved;
  };
  useGuard({ name: name(draft), dirty: () => dirty, save: async () => (await commit()) !== undefined });
  return { draft, dirty, saving, save: commit, set: setDraft, patch: (p: Partial<T>) => setDraft((d) => ({ ...d, ...p })), reset: () => setDraft(base) };
}
export type Draft<T> = ReturnType<typeof useDraft<T>>;
