import type { Database } from './database.js';

export interface MigrationSet {
  /** Module name; versions are tracked per module. */
  name: string;
  /** Append-only: never edit or reorder an entry once it has shipped. */
  migrations: readonly string[];
}

// Arbitrary constant shared by every instance so only one migrates at a time.
const MIGRATION_LOCK_KEY = 72_150_001;

/** Applies pending migrations for all modules in one transaction. Returns applied "module#version" ids. */
export async function runMigrations(db: Database, sets: readonly MigrationSet[]): Promise<string[]> {
  return db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    await tx.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      module     TEXT        NOT NULL,
      version    INTEGER     NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (module, version)
    )`);

    const applied: string[] = [];
    for (const set of sets) {
      const { rows } = await tx.query<{ version: number | null }>(
        'SELECT MAX(version) AS version FROM schema_migrations WHERE module = $1',
        [set.name],
      );
      for (let version = Number(rows[0]?.version ?? 0); version < set.migrations.length; version++) {
        await tx.exec(set.migrations[version]!);
        await tx.query('INSERT INTO schema_migrations (module, version) VALUES ($1, $2)', [set.name, version + 1]);
        applied.push(`${set.name}#${version + 1}`);
      }
    }
    return applied;
  });
}
