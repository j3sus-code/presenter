import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useGuard } from '@/stores/nav';

/**
 * An editable copy with an explicit Save. Outside changes are taken over only while nothing has been typed.
 * It lives outside React's rendering, so "is anything unsaved?" is answered from what is true now, not from what was last drawn.
 */
export function useDraft<T>(source: T, name: (d: T) => string, save: (d: T) => Promise<T | undefined>) {
  const [use] = useState(() => create(() => ({ draft: source, base: source, saving: false })));
  const { draft, base, saving } = use();
  useEffect(() => { use.setState((s) => (s.draft === s.base ? { draft: source, base: source } : s)); }, [source, use]);
  const set = (change: (d: T) => T) => use.setState((s) => ({ draft: change(s.draft) }));
  /** Resolves to the saved document, or undefined when saving failed. */
  const commit = async (): Promise<T | undefined> => {
    const sent = use.getState();
    if (sent.draft === sent.base) return sent.draft;
    use.setState({ saving: true });
    const saved = await save(sent.draft);
    use.setState((s) => (saved === undefined ? { saving: false } : { saving: false, base: saved, draft: s.draft === sent.draft ? saved : s.draft }));
    return saved;
  };
  useGuard({ name: name(draft), dirty: () => { const s = use.getState(); return s.draft !== s.base; }, save: async () => (await commit()) !== undefined });
  return { draft, dirty: draft !== base, saving, save: commit, set, patch: (p: Partial<T>) => set((d) => ({ ...d, ...p })), reset: () => use.setState((s) => ({ draft: s.base })) };
}
