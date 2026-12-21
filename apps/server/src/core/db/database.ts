import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

export function openDatabase(filePath: string): Database {
  if (filePath !== ':memory:') mkdirSync(dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    module     TEXT    NOT NULL,
    version    INTEGER NOT NULL,
    applied_at INTEGER NOT NULL,
    PRIMARY KEY (module, version)
  )`);
  return db;
}

/**
 * Applies pending migrations for one module. Migrations are append-only:
 * never edit or reorder an entry once it has shipped.
 */
export function migrate(db: Database, module: string, migrations: readonly string[]): void {
  const { version } = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations WHERE module = ?')
    .get(module) as { version: number };
  const record = db.prepare('INSERT INTO schema_migrations (module, version, applied_at) VALUES (?, ?, ?)');

  for (let next = version; next < migrations.length; next++) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[next]!);
      record.run(module, next + 1, Date.now());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function isUniqueViolation(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const errcode = (err as { errcode?: number }).errcode;
  // SQLITE_CONSTRAINT_PRIMARYKEY (1555) / SQLITE_CONSTRAINT_UNIQUE (2067)
  return errcode === 1555 || errcode === 2067 || /UNIQUE constraint failed/i.test(err.message);
}
