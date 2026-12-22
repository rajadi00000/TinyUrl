import pg from 'pg';
import type { Database, Queryable, QueryResult } from './database.js';

type PgQueryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

function adapt(target: PgQueryable): Queryable {
  return {
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await target.query(sql, params);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await target.query(sql);
    },
  };
}

export function createPostgresDatabase(connectionString: string, max: number): Database {
  const pool = new pg.Pool({ connectionString, max });

  return {
    ...adapt(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(adapt(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
