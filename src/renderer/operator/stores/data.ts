/** Small reference data needed almost everywhere, kept current from main's change events. */
import { create } from 'zustand';
import { defaultSettings, type MediaAsset, type Settings, type Theme } from '@shared/model';
import type { AppInfo } from '@shared/contract';
import { act, api } from '@/lib/api';

interface Data { settings: Settings; themes: Theme[]; media: MediaAsset[]; info: AppInfo | null; ready: boolean }
export const useData = create<Data>(() => ({ settings: defaultSettings, themes: [], media: [], info: null, ready: false }));

const loadThemes = () => act(api.themes.list().then((themes) => useData.setState({ themes })));
const loadMedia = () => act(api.media.list({}).then((media) => useData.setState({ media })));
const loadSettings = () => act(api.settings.get().then((settings) => useData.setState({ settings })));

export async function startData(): Promise<void> {
  api.on('data.changed', ({ areas }) => {
    if (areas.includes('themes')) void loadThemes();
    if (areas.includes('media')) void loadMedia();
    if (areas.includes('settings')) void loadSettings();
  });
  await Promise.all([loadThemes(), loadMedia(), loadSettings(), act(api.app.info().then((info) => useData.setState({ info })))]);
  useData.setState({ ready: true });
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const before = useData.getState().settings;
  useData.setState({ settings: { ...before, ...patch } });
  const saved = await act(api.settings.update(patch));
  useData.setState({ settings: saved ?? before });
}

export function findTheme(themes: Theme[], ...ids: (string | null | undefined)[]): Theme | null {
  for (const id of ids) {
    const t = id && themes.find((x) => x.id === id);
    if (t) return t;
  }
  return themes[0] ?? null;
}
export const themeFor = (kind: keyof Settings['defaultThemes'], ...ids: (string | null | undefined)[]): Theme | null => {
  const { themes, settings } = useData.getState();
  return findTheme(themes, ...ids, settings.defaultThemes[kind]);
};
