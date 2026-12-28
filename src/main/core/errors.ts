import { homedir } from 'node:os';
import { ZodError } from 'zod';

/** An expected failure whose message is written for the operator and shown as it is. */
export class UserError extends Error {
  override name = 'UserError';
}

const SYSTEM_MESSAGES: Record<string, string> = {
  ENOSPC: 'The disk is full. Free some space and try again.',
  EACCES: 'Access to that file or folder is blocked by the system or by another program.',
  EPERM: 'The file is in use or protected. Close other programs that use it and try again.',
  EBUSY: 'The file is in use by another program. Close it there and try again.',
  ENOENT: 'The file could not be found. It may have been moved or deleted.',
  EROFS: 'That location is read-only. Choose another folder.',
};

/** ENOSPC, EACCES … */
export const codeOf = (e: unknown): string | null => (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : null);

/** Zod's own wording ("Too big: expected array to have <=100 items") is for programmers. Messages set in the schema are kept. */
function plainIssue(issue: ZodError['issues'][number]): string {
  if (issue.code === 'too_big' && issue.message.startsWith('Too big')) {
    const unit = issue.origin === 'array' ? ' items' : issue.origin === 'string' ? ' characters' : '';
    return `the most allowed is ${issue.maximum}${unit}.`;
  }
  if (issue.code === 'too_small' && issue.message.startsWith('Too small')) {
    if (issue.minimum === 1 && issue.origin !== 'number') return 'this cannot be empty.';
    return `the least allowed is ${issue.minimum}.`;
  }
  return issue.message.startsWith('Invalid') ? 'this value is not valid.' : issue.message;
}

export function readableZodError(e: ZodError): string {
  const issue = e.issues[0];
  if (!issue) return 'Some of the information is not valid.';
  const where = issue.path.filter((p) => typeof p === 'string').join(' › ');
  const more = e.issues.length > 1 ? ` (and ${e.issues.length - 1} more)` : '';
  return `${where ? `${where}: ` : ''}${plainIssue(issue)}${more}`;
}

/** The message an operator sees. Unexpected errors never leak internals. */
export function toUserMessage(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof ZodError) return `That could not be saved. ${readableZodError(e)}`;
  const code = codeOf(e);
  return (code && SYSTEM_MESSAGES[code]) || 'Something went wrong inside Chancel. The details are in the log file.';
}

/** Log line for an error. Messages can quote document text or file names, so only system errors keep theirs, with quoted parts removed. */
export function describeForLog(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const code = codeOf(e);
  const frames = (e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 8).map((l) => l.trim().replaceAll(homedir(), '~'));
  const message = code ? ` ${e.message.replace(/'[^']*'|"[^"]*"/g, "'…'").replaceAll(homedir(), '~')}` : '';
  return `${e.name}${code ? ` [${code}]` : ''}${message}\n    ${frames.join('\n    ')}`;
}
