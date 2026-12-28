import { Check, ChevronRight } from 'lucide-react';
import { ContextMenu as RContext, DropdownMenu as RDrop } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type MenuEntry =
  | { label: string; hint?: string; onSelect: () => void; disabled?: boolean; checked?: boolean; danger?: boolean; testId?: string }
  | { label: string; items: MenuEntry[]; disabled?: boolean }
  | { heading: string }
  | null;

export const menuSurface = 'z-50 max-h-[min(70vh,var(--radix-popper-available-height))] min-w-48 overflow-y-auto rounded-md border border-line bg-panel p-1 text-sm text-ink';
export const menuItem = 'relative flex h-7 items-center gap-6 rounded-sm pl-7 pr-2 outline-none data-[highlighted]:bg-hover data-[state=open]:bg-hover data-[disabled]:text-muted/50';

const prims = { drop: RDrop, context: RContext };

/** Renders the same entry list as a dropdown or a context menu. null is a separator. */
export function MenuEntries({ entries, kind }: { entries: MenuEntry[]; kind: keyof typeof prims }) {
  const M = prims[kind] as typeof RDrop;
  return entries.map((e, i) => {
    if (!e) return <M.Separator key={i} className="mx-1 my-1 h-px bg-line" />;
    if ('heading' in e) return <M.Label key={i} className="px-2 pb-0.5 pt-1.5 text-xs text-muted">{e.heading}</M.Label>;
    if ('items' in e) {
      return (
        <M.Sub key={i}>
          <M.SubTrigger disabled={e.disabled} className={menuItem}>{e.label}<ChevronRight size={14} className="ml-auto text-muted" /></M.SubTrigger>
          <M.Portal><M.SubContent className={menuSurface} sideOffset={4}><MenuEntries entries={e.items} kind={kind} /></M.SubContent></M.Portal>
        </M.Sub>
      );
    }
    return (
      <M.Item key={i} disabled={e.disabled} onSelect={e.onSelect} data-testid={e.testId} className={cn(menuItem, e.danger && 'text-warn')} {...(e.checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': e.checked })}>
        {e.checked && <Check size={14} className="absolute left-2" aria-hidden />}
        <span className="max-w-72 truncate">{e.label}</span>
        {e.hint && <span className="ml-auto text-xs text-muted">{e.hint}</span>}
      </M.Item>
    );
  });
}

export function Dropdown({ trigger, entries, align = 'start' }: { trigger: ReactNode; entries: MenuEntry[]; align?: 'start' | 'end' }) {
  return (
    <RDrop.Root>
      <RDrop.Trigger asChild>{trigger}</RDrop.Trigger>
      <RDrop.Portal><RDrop.Content align={align} sideOffset={4} collisionPadding={8} className={menuSurface}><MenuEntries entries={entries} kind="drop" /></RDrop.Content></RDrop.Portal>
    </RDrop.Root>
  );
}

export function ContextMenu({ children, entries, onOpen }: { children: ReactNode; entries: () => MenuEntry[]; onOpen?: () => void }) {
  return (
    <RContext.Root onOpenChange={(o) => { if (o) onOpen?.(); }}>
      <RContext.Trigger asChild>{children}</RContext.Trigger>
      <RContext.Portal><RContext.Content collisionPadding={8} className={menuSurface}><LazyEntries entries={entries} /></RContext.Content></RContext.Portal>
    </RContext.Root>
  );
}
const LazyEntries = ({ entries }: { entries: () => MenuEntry[] }) => <MenuEntries entries={entries()} kind="context" />;
