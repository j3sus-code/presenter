import { t } from '@shared/i18n';
import { toast } from 'sonner';

export const api = window.Graceland;

/** Electron prefixes errors from the main process; the operator only needs the sentence after it. */
export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(\w*Error):\s*/, '') || t('Something went wrong. Try again.');
}

/** Awaits an action and reports failure as a toast. Resolves to undefined when it failed. */
export async function act<T>(action: Promise<T>, success?: string | ((result: T) => string | null)): Promise<T | undefined> {
  try {
    const result = await action;
    const text = typeof success === 'function' ? success(result) : success;
    if (text) toast.success(text);
    return result;
  } catch (error) {
    toast.error(errorText(error));
    return undefined;
  }
}

/** Like act, for actions without a result: true when it worked. */
export const attempt = async (action: Promise<unknown>, success?: string): Promise<boolean> => (await act(action.then(() => true), success)) ?? false;
