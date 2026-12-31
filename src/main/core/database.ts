import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync, backup, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { UserError } from './errors';
import { MIGRATIONS } from './migrations';
import { t } from '../../shared/i18n';

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Thin typed wrapper. The handle can be replaced (restore) without the modules noticing. */
export class Database {
  private handle: DatabaseSync | null = null;
  private statements = new Map<string, StatementSync>();
  /** True when this call to open() created the file. */
  created = false;

  constructor(readonly file: string) {}

  open(): void {
    // A power cut between the two renames of a restore leaves only the previous file.
    if (!existsSync(this.file) && existsSync(`${this.file}.old`)) renameSync(`${this.file}.old`, this.file);
    this.created = !existsSync(this.file);
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
      this.handle = db;
      this.migrate();
    } catch (e) {
      this.close();
      if (db.isOpen) db.close();
      throw e;
    }
  }

  close(): void {
    this.statements.clear();
    if (this.handle?.isOpen) this.handle.close();
    this.handle = null;
  }

  private get db(): DatabaseSync {
    if (!this.handle) throw new UserError(t('The library is not open.'));
    return this.handle;
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) this.statements.set(sql, (s = this.db.prepare(sql)));
    return s;
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] { return this.stmt(sql).all(...params) as unknown as T[]; }
  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined { return this.stmt(sql).get(...params) as unknown as T | undefined; }
  run(sql: string, ...params: SQLInputValue[]): number { return Number(this.stmt(sql).run(...params).changes); }

  tx<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw e;
    }
  }

  get version(): number { return Number(this.db.prepare('PRAGMA user_version').get()?.user_version); }

  /** Consistent copy taken in small steps, so the live output is never held up. */
  async copyTo(target: string): Promise<void> {
    if (!this.handle) throw new UserError(t('The library is not open.'));
    // Over a connection of its own that keeps to one moment: a write on the main one would make the copy fail.
    const source = new DatabaseSync(this.file, { readOnly: true });
    try {
      source.exec('BEGIN');
      source.prepare('SELECT count(*) FROM meta').get();
      await backup(source, target, { rate: 200 });
    } finally { source.close(); }
  }

  integrityProblems(): string[] {
    const rows = this.db.prepare('PRAGMA integrity_check').all().map((r) => String(Object.values(r)[0]));
    return rows.length === 1 && rows[0] === 'ok' ? [] : rows.slice(0, 5);
  }

  private migrate(): void {
    const from = this.version;
    if (from > SCHEMA_VERSION) throw new UserError(t('This library was made by a newer version of Graceland. Install the latest version to open it.'));
    if (from === SCHEMA_VERSION) return;
    if (from > 0) {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      copyFileSync(this.file, `${this.file}.v${from}.bak`);
    }
    for (let v = from; v < SCHEMA_VERSION; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]!);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }
}

export function removeDatabaseFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
}
