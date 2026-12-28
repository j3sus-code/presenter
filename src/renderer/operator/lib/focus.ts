/** Where the keyboard was before a menu or dialog took over. Radix only knows this for its own triggers. */
let last: HTMLElement | null = null;
const inOverlay = (el: Element): boolean => !!el.closest('[role=menu], [role=dialog], [role=alertdialog]');

document.addEventListener('focusin', (e) => { if (e.target instanceof HTMLElement && e.target.id !== 'main' && !inOverlay(e.target)) last = e.target; });

const usable = (el: HTMLElement | null): el is HTMLElement => !!el?.isConnected && !el.matches(':disabled') && el.getClientRects().length > 0;

/** Call while a dialog is being created: the control that opened it. Inside another dialog that is a control of that dialog. */
export function currentOpener(): HTMLElement | null {
  const now = document.activeElement;
  return now instanceof HTMLElement && now !== document.body && !now.closest('[role=menu]') ? now : last;
}
export const focusMain = (): void => document.getElementById('main')?.focus({ preventScroll: true });

/** Gives focus back after a dialog closes, unless something else has deliberately taken it. Never leaves it on body. */
export function returnFocus(opener: HTMLElement | null): void {
  const now = document.activeElement;
  if (now && now !== document.body && now.isConnected) return;
  if (usable(opener)) opener.focus({ preventScroll: true });
  if (document.activeElement === document.body) focusMain();
}
