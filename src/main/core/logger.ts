import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { describeForLog } from './errors';

const MAX_BYTES = 1_000_000;
const KEEP = 3;

/** Rotating plain-text log. Callers must not pass lyrics, names or other document content. */
export class Logger {
  constructor(private readonly file: string) { mkdirSync(dirname(file), { recursive: true }); }

  info(message: string): void { this.write('INFO', message); }
  warn(message: string): void { this.write('WARN', message); }
  error(context: string, e: unknown): void { this.write('ERROR', `${context}: ${describeForLog(e)}`); }

  private write(level: string, message: string): void {
    try {
      this.rotate();
      appendFileSync(this.file, `${new Date().toISOString()} ${level} ${message}\n`);
    } catch { /* a full disk must not take the live output down */ }
  }

  private rotate(): void {
    if ((statSync(this.file, { throwIfNoEntry: false })?.size ?? 0) < MAX_BYTES) return;
    for (let i = KEEP - 1; i >= 1; i--) {
      try { renameSync(i === 1 ? this.file : `${this.file}.${i - 1}`, `${this.file}.${i}`); } catch { /* not there yet */ }
    }
  }
}
