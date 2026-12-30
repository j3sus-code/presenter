import { matchShortcut } from '@shared/shortcuts';
import type { ShortcutAction } from '@shared/model';
import { useData } from '@/stores/data';
import { output, useLive } from '@/stores/live';
import { useNav } from '@/stores/nav';
import { api } from './api';
import { commands, matchCommand, type Command } from './commands';
import { reachedByKeyboard } from './focus';

const NOT_TEXT = ['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file'].map((x1) => `:not([type=${x1}])`).join('');
const TYPING = `input${NOT_TEXT}, textarea, [contenteditable]:not([contenteditable=false])`;
const CONTROL = 'button, a, summary, select, input, [role=switch], [role=checkbox], [role=radio], [role=slider], [role=separator]';
const TAKES_ARROWS = 'select, input[type=range], [role=radio], [role=slider], [role=separator]';
/** Commands that text fields handle themselves. */
const TEXT_KEYS = new Set<Command>([commands.undo, commands.redo, commands.cut, commands.copy, commands.paste, commands.selectAll, commands.remove, commands.duplicate, commands.bringForward, commands.sendBackward]);

const overlayOpen = () => !!document.querySelector('[role=dialog], [role=alertdialog], [role=menu]');
const pressOf = (e: KeyboardEvent) => ({ key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
const targetOf = (e: KeyboardEvent): Element => (e.target instanceof Element ? e.target : document.body);

function live(e: KeyboardEvent, action: ShortcutAction): void {
  if (action === 'exitFullscreen') {
    if (useLive.getState().state?.output.fullscreen) { e.preventDefault(); void output(api.live.setFullscreen(false)); }
    return;
  }
  e.preventDefault();
  // A held key must never run through the slides.
  if (e.repeat) return;
  const c: Command = commands[action];
  if (c.enabled?.() !== false) c.run();
}

/**
 * Runs before anything on the page. A button, list or switch that was clicked keeps the focus, but the next
 * Space or arrow is meant for the slides. Only somebody who moved there with the keyboard means the control itself.
 */
export function handleKeyFirst(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || overlayOpen()) return;
  // Off air, away from the slides, there is nothing for these keys to run.
  if (!useLive.getState().state?.live && useNav.getState().page !== 'workspace') return;
  const target = targetOf(e);
  if (target.closest(TYPING)) return;
  const control = target.closest(CONTROL);
  if (!control) return;
  const native = reachedByKeyboard(control) && (/^(Space|Enter|NumpadEnter)$/.test(e.code) || (e.code.startsWith('Arrow') && control.matches(TAKES_ARROWS)) || (e.code.startsWith('Page') && control.matches('input[type=range]')));
  if (native) return;
  const press = pressOf(e);
  const action = matchCommand(press) ? null : matchShortcut(useData.getState().settings.shortcuts, press);
  if (!action || action === 'exitFullscreen' || (commands[action] as Command).enabled?.() === false) return;
  e.stopPropagation();
  live(e, action);
}

export function handleKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || overlayOpen()) return;
  const target = targetOf(e);
  const typing = !!target.closest(TYPING);
  const press = pressOf(e);
  const command = matchCommand(press);
  if (command) {
    if (typing && TEXT_KEYS.has(command)) return;
    if (typing && !e.ctrlKey && !e.metaKey && !/^F\d/.test(e.key)) return;
    if (e.key === 'Backspace' && target.closest('button')) return;
    e.preventDefault();
    if (command.enabled?.() !== false && !e.repeat) command.run();
    return;
  }
  if (typing) return;
  const action = matchShortcut(useData.getState().settings.shortcuts, press);
  // Any other key still unhandled on a control here was left to it by handleKeyFirst.
  if (action && (action === 'exitFullscreen' || !target.closest(CONTROL))) live(e, action);
}
