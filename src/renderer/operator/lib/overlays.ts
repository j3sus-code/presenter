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
/** What was open when the pointer went down on the page itself. A panel that closes because of that press has nothing left to protect from; one opened by it has. */
let dismissed = new Set<Element>();
export const noteClosed = (): void => { closedAt = performance.now(); };
/** Something has just closed: what comes now may still have been meant for it. */
export const settling = (): boolean => performance.now() - closedAt < SETTLE_MS;

const layersIn = (n: Node): Element[] => (n instanceof Element ? [...(n.matches(LAYER) ? [n] : []), ...n.querySelectorAll(LAYER)] : []);
// Everything that opens over the page is a child of the body.
new MutationObserver((changes) => { if (changes.some((c) => [...c.removedNodes].flatMap(layersIn).some((l) => !dismissed.has(l)))) { noteClosed(); for (const ms of [0, 60, 250]) setTimeout(markReturned, ms); } }).observe(document.body, { childList: true });

export const panelOpen = (): boolean => !!document.querySelector(PANEL);
export const inPanel = (el: Element): boolean => !!el.closest(PANEL);
/** A question, dialog or menu that has to be answered first. */
export const blocked = (): boolean => [...document.querySelectorAll(LAYER)].some((el) => !el.matches(PANEL));

/* ---------- Focus given back ---------- */

const returned = new WeakSet<Element>();
let pressing = false;
let tabbing = false;
document.addEventListener('keydown', (e) => { tabbing = e.key === 'Tab'; dismissed = new Set(); }, true);
/** Focus came back here from something that closed, so Enter means this control, however it was used before. */
export const givenBack = (el: Element): boolean => returned.has(el);
/** Looks where the focus is. The event below comes late, or not at all, while another program's window is in front. */
function markReturned(): void {
  const el = document.activeElement;
  if (settling() && !pressing && !tabbing && el && el !== document.body && !el.closest(LAYER)) returned.add(el);
}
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

// Pressing on the page is a new intention and taken at its word, unless it is the second half of a double click that began in something now closed.
let lastInLayer: { x: number; y: number; at: number } | null = null;
document.addEventListener('pointerdown', (e) => {
  dismissed = new Set();
  if (!(e.target instanceof Element) || e.target.closest(LAYER)) return;
  const l = lastInLayer;
  if (l && performance.now() - l.at < SETTLE_MS && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 10) return;
  dismissed = new Set(document.querySelectorAll(LAYER));
  closedAt = -Infinity;
}, true);

interface Hit { target: Element; layer: Element | null }
let hits: [Hit | null, Hit | null] = [null, null];
document.addEventListener('click', (e) => {
  // detail 0 is a click made with the keyboard.
  if (!(e.target instanceof Element) || e.detail === 0) return;
  const before = hits[1];
  lastInLayer = e.target.closest(LAYER) ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
  hits = [e.detail > 1 ? before : null, { target: e.target, layer: e.target.closest(LAYER) }];
  // The second half of a double click, whose first half closed what was here.
  if (e.detail > 1 && before?.layer && !before.layer.isConnected) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
/** Both clicks of the double click landed on this element, and nothing had just closed over it. */
export const doubleClicked = (el: Element): boolean => !settling() && hits.every((h) => !!h && el.contains(h.target));
