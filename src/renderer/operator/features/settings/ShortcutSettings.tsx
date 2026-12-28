import { Plus, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { defaultShortcuts, shortcutActions, type ShortcutAction } from '@shared/model';
import { accelerator, shortcutConflicts } from '@shared/shortcuts';
import { Button } from '@/components/ui/button';
import { describeKeys, reservedFor } from '@/lib/commands';
import { cn } from '@/lib/cn';
import { titles } from '@/lib/format';
import { updateSettings, useData } from '@/stores/data';
import { confirm } from '@/stores/dialogs';

export function ShortcutSettings() {
  const shortcuts = useData((s) => s.settings.shortcuts);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const conflicts = shortcutConflicts(shortcuts);
  const save = (action: ShortcutAction, keys: string[]) => updateSettings({ shortcuts: { ...shortcuts, [action]: keys } });
  useEffect(() => {
    if (!recording) return;
    // Captured first, so the key being recorded cannot trigger anything else.
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const accel = accelerator({ key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
      if (!accel) return;
      const reserved = reservedFor(accel);
      setRecording(null);
      if (reserved) { setNote(`${describeKeys(accel)} is already used for "${reserved}". Choose another key.`); return; }
      setNote(null);
      const now = shortcuts[recording] ?? [];
      if (now.includes(accel)) return;
      const add = (from: typeof shortcuts) => updateSettings({ shortcuts: { ...from, [recording]: [...now, accel] } });
      const owner = shortcutActions.find((x) => shortcuts[x]?.includes(accel));
      if (!owner) { void add(shortcuts); return; }
      void confirm({ title: `${describeKeys(accel)} is already used for "${titles.shortcut[owner]}"`, body: `Move it to "${titles.shortcut[recording]}"? One key can only do one thing.`, confirm: 'Move the key' })
        .then((yes) => { if (yes) void add({ ...shortcuts, [owner]: shortcuts[owner].filter((k) => k !== accel) }); });
    };
    const cancel = () => setRecording(null);
    window.addEventListener('keydown', press, true);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', press, true); window.removeEventListener('blur', cancel); };
  }, [recording, shortcuts]);
  const reset = async () => { if (await confirm({ title: 'Reset live shortcuts?', body: 'All of them go back to the original keys.', confirm: 'Reset shortcuts' })) { setNote(null); await updateSettings({ shortcuts: defaultShortcuts }); } };
  return (
    <div className="max-w-2xl">
      <p className="mb-4 max-w-xl text-muted">These keys run the service. They are ignored while you type in a field or while a dialog is open. Most clickers send Page Down and Page Up.</p>
      {(note || conflicts.length > 0) && <div role="alert" className="mb-3 flex gap-2 rounded-sm border border-warn/50 px-3 py-2"><TriangleAlert size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden /><div>{note && <p>{note}</p>}{conflicts.map((c) => <p key={c.accelerator}>{describeKeys(c.accelerator)} is set for {c.actions.map((a) => `"${titles.shortcut[a]}"`).join(' and ')}. Only the first one works.</p>)}</div></div>}
      <dl>
        {shortcutActions.map((a) => {
          const keys = shortcuts[a] ?? [];
          return (
            <div key={a} className="flex min-h-11 items-center gap-3 border-b border-line py-1.5" data-testid={`shortcut-${a}`}>
              <dt className="w-52 shrink-0">{titles.shortcut[a]}</dt>
              <dd className="flex flex-1 flex-wrap items-center gap-1.5">
                {keys.map((k) => <span key={k} className={cn('flex h-7 items-center rounded-sm border border-line bg-raised pl-2', conflicts.some((c) => c.accelerator === k) && 'border-warn')}>{describeKeys(k)}<button type="button" aria-label={`Remove ${describeKeys(k)} from ${titles.shortcut[a]}`} onClick={() => void save(a, keys.filter((x) => x !== k))} className="grid h-full w-6 place-items-center rounded-sm text-muted hover:text-ink"><X size={13} aria-hidden /></button></span>)}
                {!keys.length && <span className="text-muted">No key</span>}
              </dd>
              {recording === a ? <Button onClick={() => setRecording(null)} className="border-ink" data-testid="shortcut-recording">Press a key…</Button> : <Button variant="ghost" disabled={keys.length >= 6} onClick={() => setRecording(a)} aria-label={`Add a key for ${titles.shortcut[a]}`}><Plus size={14} aria-hidden />Add key</Button>}
            </div>
          );
        })}
      </dl>
      <Button className="mt-4" onClick={() => void reset()}>Reset to original keys</Button>
    </div>
  );
}
