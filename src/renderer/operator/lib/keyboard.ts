import { matchShortcut } from '@shared/shortcuts';
import type { ShortcutAction } from '@shared/model';
import { useData } from '@/stores/data';
import { output, useLive } from '@/stores/live';
import { useNav } from '@/stores/nav';
import { api } from './api';
import { commands, matchCommand, type Command } from './commands';
import { reachedByKeyboard } from './focus';
import { blocked, givenBack, inPanel, panelOpen, settling } from './overlays';

const NOT_TEXT = ['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file'].map((x1) => `:not([type=${x1}])`).join('');
const TYPING = `input${NOT_TEXT}, textarea, [contenteditable]:not([contenteditable=false])`;
const CONTROL = 'button, a, summary, select, input, [role=switch], [role=checkbox], [role=radio], [role=slider], [role=separator]';
const TAKES_ARROWS = 'select, input[type=range], [role=radio], [role=slider], [role=separator]';
/** Commands that text fields handle themselves. */
const TEXT_KEYS = new Set<Command>([commands.undo, commands.redo, commands.cut, commands.copy, commands.paste, commands.selectAll, commands.remove, commands.duplicate, commands.bringForward, commands.sendBackward]);

const pressOf = (e: KeyboardEvent) => ({ key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
const targetOf = (e: KeyboardEvent): Element => (e.target instanceof Element ? e.target : document.body);

function live(e: KeyboardEvent, action: ShortcutAction): void {
  if (action === 'exitFullscreen') {
    if (useLive.getState().state?.output.fullscreen) { e.preventDefault(); void output(api.live.setFullscreen(false)); }
    return;
  }
  e.preventDefault();
  // A held key must never run through the slides. One meant for a panel that is open, or has just closed, must never send one. F5 is never meant for a panel.
  if (e.repeat || (action === 'goLive' && e.code !== 'F5' && (panelOpen() || settling()))) return;
  const c: Command = commands[action];
  if (c.enabled?.() !== false) c.run();
}

/**
 * Runs before anything on the page. A button, list or switch that was clicked keeps the focus, but the next
 * Space or arrow is meant for the slides. Only somebody who moved there with the keyboard means the control itself.
 */
export function handleKeyFirst(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || blocked()) return;
  const enter = /^(Enter|NumpadEnter)$/.test(e.code);
  // The second half of a double press: its first half has just closed a panel and given the focus back.
  if (enter && settling() && givenBack(targetOf(e)) && !targetOf(e).closest(TYPING)) { e.preventDefault(); e.stopPropagation(); return; }
  // Off air, away from the slides, there is nothing for these keys to run.
  if (!useLive.getState().state?.live && useNav.getState().page !== 'workspace') return;
  const target = targetOf(e);
  // The tool panels open with the cursor in a small field, where the clicker's Page Up and Page Down would do nothing.
  if (target.closest(TYPING) && !(e.code.startsWith('Page') && inPanel(target))) return;
  const control = target.closest(`${CONTROL}, textarea`);
  if (!control) return;
  const panel = inPanel(control);
  const native = (enter && (panel || givenBack(control))) || (reachedByKeyboard(control) && (enter || e.code === 'Space' || (e.code.startsWith('Arrow') && control.matches(TAKES_ARROWS))
    // Page Up and Page Down come from the clicker, whatever the open panel has in focus.
    || (!panel && e.code.startsWith('Page') && control.matches('input[type=range]'))));
  if (native) return;
  const press = pressOf(e);
  const action = matchCommand(press) ? null : matchShortcut(useData.getState().settings.shortcuts, press);
  if (!action || action === 'exitFullscreen' || (commands[action] as Command).enabled?.() === false) return;
  e.stopPropagation();
  live(e, action);
}

export function handleKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || blocked()) return;
  const target = targetOf(e);
  const typing = !!target.closest(TYPING);
  const press = pressOf(e);
  const command = matchCommand(press);
  // An open panel keeps the editing keys to itself; only the keys that run the service go through.
  if (command && panelOpen()) return;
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
