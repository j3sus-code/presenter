import { shortcutActions, type Settings, type ShortcutAction } from './model';

export interface KeyPress { key: string; code: string; ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }

/**
 * Canonical accelerator, e.g. "Ctrl+Shift+B". Letters and digits use the physical key (code), so
 * shortcuts keep working when the keyboard is switched to a non-Latin layout such as Cyrillic.
 */
export function accelerator(k: KeyPress): string | null {
  let key: string;
  if (/^Key[A-Z]$/.test(k.code)) key = k.code.slice(3);
  else if (/^Digit\d$/.test(k.code)) key = k.code.slice(5);
  else if (/^(Control|Alt|Shift|Meta|AltGraph|CapsLock)/.test(k.key) || !k.code) return null;
  else key = k.code === 'NumpadEnter' ? 'Enter' : k.code;
  return `${k.ctrl ? 'Ctrl+' : ''}${k.meta ? 'Meta+' : ''}${k.alt ? 'Alt+' : ''}${k.shift ? 'Shift+' : ''}${key}`;
}

export function matchShortcut(shortcuts: Settings['shortcuts'], k: KeyPress): ShortcutAction | null {
  const pressed = accelerator(k);
  return pressed ? (shortcutActions.find((a) => shortcuts[a]?.includes(pressed)) ?? null) : null;
}

/** Accelerators assigned to more than one action. */
export function shortcutConflicts(shortcuts: Settings['shortcuts']): { accelerator: string; actions: ShortcutAction[] }[] {
  const seen = new Map<string, ShortcutAction[]>();
  for (const action of shortcutActions) for (const a of new Set(shortcuts[action])) seen.set(a, [...(seen.get(a) ?? []), action]);
  return [...seen].filter(([, actions]) => actions.length > 1).map(([a, actions]) => ({ accelerator: a, actions }));
}

const KEY_LABELS: Record<string, string> = { ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', PageDown: 'Page Down', PageUp: 'Page Up', Escape: 'Esc', Period: '.', Comma: ',' };
export const describeAccelerator = (a: string): string => a.split('+').map((p) => KEY_LABELS[p] ?? p).join(' + ');
