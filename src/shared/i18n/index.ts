/**
 * English text is the key: t('Go live'), t('{n} slides', { n }). Anything without a translation shows in English.
 * One language at a time per process; main and each window call setLanguage from settings.language.
 */
import type { Language } from '../model';
import { mnEngine } from './mn-engine';
import { mnShared } from './mn-shared';
import { mnUi } from './mn-ui';

const dictionaries: Record<Exclude<Language, 'en'>, Record<string, string>> = { mn: { ...mnShared, ...mnEngine, ...mnUi } };
let current: Language = 'en';

export function setLanguage(language: Language): void { current = language; }
export const language = (): Language => current;
/** For Intl date and number formats. */
export const locale = (): string => (current === 'mn' ? 'mn-MN' : 'en-GB');

export function t(text: string, params: Record<string, string | number> = {}): string {
  const found = current === 'en' ? text : (dictionaries[current][text] ?? text);
  return found.replace(/\{(\w+)\}/g, (all, name: string) => (name in params ? String(params[name]) : all));
}
/** English needs two forms after a number; Mongolian uses one. Both keys must be translated. */
export const tn = (n: number, one: string, many: string, params: Record<string, string | number> = {}): string => t(n === 1 ? one : many, { n, ...params });
export const hasTranslation = (language: Exclude<Language, 'en'>, text: string): boolean => text in dictionaries[language];
