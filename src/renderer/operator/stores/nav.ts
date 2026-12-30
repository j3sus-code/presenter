import { t } from '@shared/i18n';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { choose } from './dialogs';

export type Page = 'home' | 'services' | 'presentations' | 'songs' | 'bible' | 'media' | 'templates' | 'announcements' | 'settings' | 'workspace';

/** An editor with an explicit Save registers one of these so nothing typed can be lost by leaving. */
export interface Guard { name: string; dirty: () => boolean; save: () => Promise<boolean> }
let guard: Guard | null = null;

interface Nav { page: Page; /** The open item on each page. */ ids: Partial<Record<Page, string>>; collapsed: boolean | null; /** Something the page should do once it is shown, e.g. focus its search box. */ intent: string | null }
export const useNav = create<Nav>(() => ({ page: 'home', ids: {}, collapsed: null, intent: null }));

export const activeGuard = (): Guard | null => (guard?.dirty() ? guard : null);

export async function passGuard(): Promise<boolean> {
  const g = activeGuard();
  if (!g) return true;
  const answer = await choose({ title: t('Save changes to {name}?', { name: g.name }), body: t('If you do not save, your latest changes will be lost.'), confirm: t('Save'), alternative: t('Discard changes'), cancel: t('Keep editing') });
  if (!answer) return false;
  if (answer === 'confirm' && !(await g.save())) return false;
  guard = null;
  return true;
}

/** Pass id undefined to keep what was open on that page, null to clear it. */
export async function go(page: Page, id?: string | null): Promise<boolean> {
  const now = useNav.getState();
  if (page === now.page && (id === undefined || id === now.ids[page])) return true;
  if (!(await passGuard())) return false;
  useNav.setState((s) => ({ page, ids: id === undefined ? s.ids : { ...s.ids, [page]: id ?? undefined } }));
  return true;
}

export async function goWith(page: Page, intent: string): Promise<void> { if (await go(page)) useNav.setState({ intent }); }

export function useGuard(g: Guard): void {
  const latest = useRef(g);
  useEffect(() => { latest.current = g; });
  useEffect(() => {
    const mine: Guard = { get name() { return latest.current.name; }, dirty: () => latest.current.dirty(), save: () => latest.current.save() };
    guard = mine;
    return () => { if (guard === mine) guard = null; };
  }, []);
}
