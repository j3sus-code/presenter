import { t } from '@shared/i18n';
import type { Theme } from '@shared/model';

const builtIn: Record<string, () => string> = {
  'Still Waters': () => t('Still Waters'), 'Vellum': () => t('Vellum'), 'Margin Notes': () => t('Margin Notes'), 'Notice Board': () => t('Notice Board'), 'Doors at Seven': () => t('Doors at Seven'),
  'Evergreen': () => t('Evergreen'), 'First Light': () => t('First Light'), 'Frequency': () => t('Frequency'), 'Quiet Room': () => t('Quiet Room'),
};
/** Built-in themes are stored under their English names. */
export const themeName = (theme: Pick<Theme, 'name' | 'builtIn'>): string => (theme.builtIn ? (builtIn[theme.name]?.() ?? theme.name) : theme.name);
export const themeOptions = (themes: Theme[]): (readonly [string, string])[] => themes.map((x) => [x.id, themeName(x)] as const);
/** The first choice of a theme list: whatever the settings say. */
export const defaultThemeOption = (theme: Theme | null): readonly [string, string] => ['', theme ? t('Default ({name})', { name: themeName(theme) }) : t('Default')];
