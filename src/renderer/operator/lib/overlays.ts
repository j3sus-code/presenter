/**
 * Keeps a press or click that was meant for a panel, menu or question from reaching the audience once that has closed.
 * It watches the page itself, so nothing that opens over the page has to take part.
 */
const LAYER = '[role=dialog], [role=alertdialog], [role=menu]';
/** Small panels beside the slides. The show goes on while one is open. */
const PANEL = '[data-side-panel]';
/** Longer than a person's double press or double click. */
const SETTLE_MS = 700;

let closedAt = -Infinity;
export const noteClosed = (): void => { closedAt = performance.now(); };
/** Something has just closed: what comes now may still have been meant for it. */
export const settling = (): boolean => performance.now() - closedAt < SETTLE_MS;

const holds = (n: Node, what: string): boolean => n instanceof Element && (n.matches(what) || !!n.querySelector(what));
// Everything that opens over the page is a child of the body.
new MutationObserver((changes) => { if (changes.some((c) => [...c.removedNodes].some((n) => holds(n, LAYER)))) noteClosed(); }).observe(document.body, { childList: true });

export const panelOpen = (): boolean => !!document.querySelector(PANEL);
export const inPanel = (el: Element): boolean => !!el.closest(PANEL);
/** A question, dialog or menu that has to be answered first. */
export const blocked = (): boolean => [...document.querySelectorAll(LAYER)].some((el) => !el.matches(PANEL));

/* ---------- Focus given back ---------- */

const returned = new WeakSet<Element>();
let pressing = false;
let tabbing = false;
document.addEventListener('keydown', (e) => { tabbing = e.key === 'Tab'; }, true);
/** Focus came back here from something that closed, so Enter means this control, however it was used before. */
export const givenBack = (el: Element): boolean => returned.has(el);
let focused: EventTarget | null = null;
document.addEventListener('focusin', (e) => {
  // The window coming to the front focuses the same control again; nothing was given back then.
  const again = e.target === focused;
  focused = e.target;
  if (!again && settling() && !pressing && !tabbing && e.target instanceof Element && !e.target.closest(LAYER)) returned.add(e.target);
});
document.addEventListener('pointerdown', (e) => { pressing = true; for (let el = e.target instanceof Element ? e.target : null; el; el = el.parentElement) returned.delete(el); }, true);
for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => { pressing = false; }, true);

/* ---------- Clicks ---------- */

interface Hit { target: Element; layer: Element | null }
let hits: [Hit | null, Hit | null] = [null, null];
document.addEventListener('click', (e) => {
  // detail 0 is a click made with the keyboard.
  if (!(e.target instanceof Element) || e.detail === 0) return;
  const before = hits[1];
  hits = [e.detail > 1 ? before : null, { target: e.target, layer: e.target.closest(LAYER) }];
  // The second half of a double click, whose first half closed what was here.
  if (e.detail > 1 && before?.layer && !before.layer.isConnected) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
/** Both clicks of the double click landed on this element, and nothing had just closed over it. */
export const doubleClicked = (el: Element): boolean => !settling() && hits.every((h) => !!h && el.contains(h.target));
