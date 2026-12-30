/** Texts for the phone pages. Only their own dictionary is sent to the phone, not the whole program's. */
import { mnNetwork } from '@shared/i18n/mn-network';
import type { Language } from '@shared/model';

let current: Language = 'en';
export function setLanguage(language: Language): void { current = language; document.documentElement.lang = language; }
export const language = (): Language => current;
export function t(text: string, params: Record<string, string | number> = {}): string {
  const found = current === 'mn' ? (mnNetwork[text] ?? text) : text;
  return found.replace(/\{(\w+)\}/g, (all, name: string) => (name in params ? String(params[name]) : all));
}
