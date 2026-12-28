import { matchShortcut } from '@shared/shortcuts';
import { useData } from '@/stores/data';
import { output, useLive } from '@/stores/live';
import { api } from './api';
import { commands, matchCommand, type Command } from './commands';

const TYPING = 'input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable]:not([contenteditable=false])';
/** Commands that text fields handle themselves. */
const TEXT_KEYS = new Set<Command>([commands.undo, commands.redo, commands.cut, commands.copy, commands.paste, commands.selectAll, commands.remove, commands.duplicate, commands.bringForward, commands.sendBackward]);

const overlayOpen = () => !!document.querySelector('[role=dialog], [role=alertdialog], [role=menu]');

export function handleKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing) return;
  const target = e.target instanceof Element ? e.target : document.body;
  const typing = !!target.closest(TYPING);
  if (overlayOpen()) return;
  const press = { key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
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
  if (!action) return;
  if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && target.closest('button, a, summary, [role=switch], [role=checkbox], [role=separator]')) return;
  if (e.code.startsWith('Arrow') && target.closest('[role=separator], [role=slider], input[type=range]')) return;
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
