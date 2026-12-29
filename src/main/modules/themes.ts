import { defaultSettings, themeCategories, themeSchema, uid, type Settings, type Theme } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { nowIso } from '../core/text';
import { BUILT_IN_THEMES } from './builtin-themes';
import type { SettingsStore } from './settings';
import { t } from '../../shared/i18n';

export type ThemeUse = keyof Settings['defaultThemes'];

export class Themes {
  constructor(private readonly db: Database, private readonly settings: SettingsStore, private readonly mediaType: (id: string) => 'image' | 'video' | 'audio' | null) {}

  /** Built-ins are rewritten at every start, so an update can improve them. */
  installBuiltIns(): void {
    this.db.tx(() => {
      this.db.run('DELETE FROM themes WHERE built_in = 1');
      for (const t of BUILT_IN_THEMES) this.write(themeSchema.parse(t));
    });
  }

  list(): Theme[] {
    return this.db.all<{ data: string }>('SELECT data FROM themes').map((r) => themeSchema.parse(JSON.parse(r.data)))
      .sort((a, b) => Number(b.builtIn) - Number(a.builtIn) || themeCategories.indexOf(a.category) - themeCategories.indexOf(b.category) || a.name.localeCompare(b.name));
  }

  find(id: string | null): Theme | null {
    const row = id ? this.db.get<{ data: string }>('SELECT data FROM themes WHERE id = ?', id) : undefined;
    return row ? themeSchema.parse(JSON.parse(row.data)) : null;
  }

  get(id: string): Theme {
    const theme = this.find(id);
    if (!theme) throw new UserError(t('That theme no longer exists.'));
    return theme;
  }

  /** The document's own theme, or the default for its kind with the church's default background applied. */
  forUse(id: string | null, use: ThemeUse): Theme {
    const own = this.find(id);
    if (own) return own;
    const s = this.settings.get();
    const theme = this.find(s.defaultThemes[use]) ?? this.get(defaultSettings.defaultThemes[use]);
    const mediaId = s.defaultBackgroundMediaId;
    const type = mediaId ? this.mediaType(mediaId) : null;
    if (mediaId && type === 'image') theme.background = { type: 'image', mediaId, fit: 'cover', dim: 0.4 };
    if (mediaId && type === 'video') theme.background = { type: 'video', mediaId, fit: 'cover', dim: 0.4, loop: true };
    return theme;
  }

  save(input: Theme): Theme {
    const theme = themeSchema.parse(input);
    if (this.isBuiltIn(theme.id)) throw new UserError(t('Built-in themes cannot be changed. Duplicate it and edit the copy.'));
    const saved = { ...theme, builtIn: false, updatedAt: nowIso() };
    this.write(saved);
    return saved;
  }

  duplicate(id: string): Theme {
    const theme = this.get(id);
    return this.save({ ...theme, id: uid(), name: t('{name} copy', { name: theme.name.slice(0, 180) }), builtIn: false });
  }

  remove(id: string): void {
    if (this.isBuiltIn(id)) throw new UserError(t('Built-in themes cannot be deleted.'));
    this.db.tx(() => {
      this.db.run('DELETE FROM themes WHERE id = ?', id);
      const { defaultThemes } = this.settings.get();
      const uses = (Object.keys(defaultThemes) as ThemeUse[]).filter((u) => defaultThemes[u] === id);
      if (uses.length) this.settings.update({ defaultThemes: { ...defaultThemes, ...Object.fromEntries(uses.map((u) => [u, defaultSettings.defaultThemes[u]])) } });
    });
  }

  private isBuiltIn(id: string): boolean { return id.startsWith('builtin-'); }

  private write(t: Theme): void {
    this.db.run('INSERT OR REPLACE INTO themes (id, name, category, built_in, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)', t.id, t.name, t.category, Number(t.builtIn), JSON.stringify(t), t.updatedAt);
  }
}
