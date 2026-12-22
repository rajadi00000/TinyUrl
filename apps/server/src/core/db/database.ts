export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  /** One parameterised statement ($1, $2, ...). */
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** One or more statements without parameters (migrations). */
  exec(sql: string): Promise<void>;
}

/** Postgres-dialect database shared by all modules. Backed by `pg` in production and PGlite locally. */
export interface Database extends Queryable {
  transaction<R>(fn: (tx: Queryable) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

export interface DatabaseConfig {
  url: string | undefined;
  poolMax: number;
  pgliteDataDir: string;
}

export async function openDatabase(config: DatabaseConfig): Promise<Database> {
  if (config.url) {
    const { createPostgresDatabase } = await import('./postgres.js');
    return createPostgresDatabase(config.url, config.poolMax);
  }
  const { createPgliteDatabase } = await import('./pglite.js');
  return createPgliteDatabase(config.pgliteDataDir);
}

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown })?.code === '23505';
}
