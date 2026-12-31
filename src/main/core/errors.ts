import { homedir } from 'node:os';
import { ZodError } from 'zod';
import { t } from '../../shared/i18n';

/** An expected failure whose message is written for the operator and shown as it is. */
export class UserError extends Error {
  override name = 'UserError';
}

function systemMessage(code: string | null): string | null {
  switch (code) {
    case 'ENOSPC': return t('The disk is full. Free some space and try again.');
    case 'EACCES': return t('Access to that file or folder is blocked by the system or by another program.');
    case 'EPERM': return t('The file is in use or protected. Close other programs that use it and try again.');
    case 'EBUSY': return t('The file is in use by another program. Close it there and try again.');
    case 'ENOENT': return t('The file could not be found. It may have been moved or deleted.');
    case 'EROFS': return t('That location is read-only. Choose another folder.');
    default: return null;
  }
}

/** Names of the fields people can get wrong; the others are only ever filled in by Graceland itself. */
const FIELDS: Record<string, () => string> = {
  title: () => t('title'), name: () => t('name'), text: () => t('text'), translation: () => t('translation'), author: () => t('author'), copyright: () => t('copyright'), tempo: () => t('tempo'), key: () => t('key'),
  category: () => t('category'), notes: () => t('notes'), label: () => t('label'), body: () => t('body'), sections: () => t('sections'), arrangements: () => t('arrangements'), slides: () => t('slides'),
  elements: () => t('elements'), items: () => t('items'), verses: () => t('verses'), durationSec: () => t('length'), displaySec: () => t('display time'), autoAdvanceSec: () => t('automatic advance'),
  churchName: () => t('church name'), messagePresets: () => t('ready-made messages'), shortcuts: () => t('shortcuts'), color: () => t('colour'), fontSize: () => t('font size'), date: () => t('date'),
};

/** ENOSPC, EACCES … */
export const codeOf = (e: unknown): string | null => (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : null);

/** Zod's own wording ("Too big: expected array to have <=100 items") is for programmers. Messages set in the schema are kept. */
function plainIssue(issue: ZodError['issues'][number]): string {
  if (issue.code === 'too_big' && issue.message.startsWith('Too big')) {
    const n = String(issue.maximum);
    return issue.origin === 'array' ? t('the most allowed is {n} items.', { n }) : issue.origin === 'string' ? t('the most allowed is {n} characters.', { n }) : t('the most allowed is {n}.', { n });
  }
  if (issue.code === 'too_small' && issue.message.startsWith('Too small')) {
    return issue.minimum === 1 && issue.origin !== 'number' ? t('this cannot be empty.') : t('the least allowed is {n}.', { n: String(issue.minimum) });
  }
  // The rest are the messages written into the schemas in model.ts.
  return issue.message.startsWith('Invalid') ? t('this value is not valid.') : t(issue.message);
}

export function readableZodError(e: ZodError): string {
  const issue = e.issues[0];
  if (!issue) return t('Some of the information is not valid.');
  const where = issue.path.filter((p) => typeof p === 'string').map((p) => FIELDS[p]?.() ?? p).join(' › ');
  const rest = e.issues.length - 1;
  return `${where ? `${where}: ` : ''}${plainIssue(issue)}${rest ? ` ${t('(and {n} more)', { n: rest })}` : ''}`;
}

/** The message an operator sees. Unexpected errors never leak internals. */
export function toUserMessage(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof ZodError) return t('That could not be saved. {reason}', { reason: readableZodError(e) });
  return systemMessage(codeOf(e)) ?? t('Something went wrong inside Graceland. The details are in the log file.');
}

/** Log line for an error. Messages can quote document text or file names, so only system errors keep theirs, with quoted parts removed. */
export function describeForLog(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const code = codeOf(e);
  const frames = (e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 8).map((l) => l.trim().replaceAll(homedir(), '~'));
  const message = code ? ` ${e.message.replace(/'[^']*'|"[^"]*"/g, "'…'").replaceAll(homedir(), '~')}` : '';
  return `${e.name}${code ? ` [${code}]` : ''}${message}\n    ${frames.join('\n    ')}`;
}
