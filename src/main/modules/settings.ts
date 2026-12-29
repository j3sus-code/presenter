import { defaultSettings, settingsSchema, type Language, type Settings, type ShortcutAction } from '../../shared/model';
import { describeAccelerator, shortcutConflicts } from '../../shared/shortcuts';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { t } from '../../shared/i18n';

const actionNames = (): Record<ShortcutAction, string> => ({ next: t('Next'), previous: t('Previous'), goLive: t('Go live'), black: t('Black'), clear: t('Clear'), logo: t('Logo'), restore: t('Restore'), exitFullscreen: t('Leave full screen') });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class SettingsStore {
  private cache: Settings | null = null;
  /** `language` applies until one has been chosen. */
  constructor(private readonly db: Database, private readonly language: Language = 'en') {}

  /** Stored values over defaults, field by field, so a new or damaged field falls back alone. */
  get(): Settings {
    if (this.cache) return structuredClone(this.cache);
    const merged: Record<string, unknown> = { ...structuredClone(defaultSettings), language: this.language };
    for (const { key, value } of this.db.all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
      if (!(key in settingsSchema.shape)) continue;
      let stored: unknown;
      try { stored = JSON.parse(value); } catch { continue; }
      const base = merged[key];
      const parsed = settingsSchema.shape[key as keyof Settings].safeParse(isObject(base) && isObject(stored) ? { ...base, ...stored } : stored);
      if (parsed.success) merged[key] = parsed.data;
    }
    this.cache = settingsSchema.parse(merged);
    return structuredClone(this.cache);
  }

  update(patch: Partial<Settings>): Settings {
    if (patch.shortcuts) {
      const conflict = shortcutConflicts(patch.shortcuts)[0];
      if (conflict) throw new UserError(t('{key} is already used for {actions}. Choose another key.', { key: describeAccelerator(conflict.accelerator), actions: conflict.actions.map((a) => actionNames()[a]).join(t(' and ')) }));
    }
    const next = settingsSchema.parse({ ...this.get(), ...patch });
    this.db.tx(() => {
      for (const key of Object.keys(patch) as (keyof Settings)[]) {
        this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(next[key]));
      }
    });
    this.cache = next;
    return structuredClone(next);
  }

  /** After a restore the stored values belong to another library. */
  reload(): void { this.cache = null; }
}
