import type { StatementSync } from 'node:sqlite';
import { isUniqueViolation, migrate, type Database } from '../../../../core/db/database.js';
import {
  DuplicateCodeError,
  type ShortUrlRepository,
} from '../../application/ports/ShortUrlRepository.js';
import type { ShortUrl } from '../../domain/ShortUrl.js';

interface ShortUrlRow {
  code: string;
  original_url: string;
  created_at: number;
  expires_at: number | null;
  clicks: number;
}

const MIGRATIONS = [
  `CREATE TABLE short_urls (
     code         TEXT PRIMARY KEY,
     original_url TEXT    NOT NULL,
     created_at   INTEGER NOT NULL,
     expires_at   INTEGER,
     clicks       INTEGER NOT NULL DEFAULT 0
   )`,
];

export class SqliteShortUrlRepository implements ShortUrlRepository {
  private readonly insertStmt: StatementSync;
  private readonly findStmt: StatementSync;
  private readonly incrementStmt: StatementSync;

  constructor(private readonly db: Database) {
    migrate(db, 'links', MIGRATIONS);

    this.insertStmt = this.db.prepare(
      `INSERT INTO short_urls (code, original_url, created_at, expires_at, clicks)
       VALUES (?, ?, ?, ?, ?)`,
    );
    this.findStmt = this.db.prepare('SELECT * FROM short_urls WHERE code = ?');
    this.incrementStmt = this.db.prepare('UPDATE short_urls SET clicks = clicks + 1 WHERE code = ?');
  }

  async create(entry: ShortUrl): Promise<void> {
    try {
      this.insertStmt.run(
        entry.code,
        entry.originalUrl,
        entry.createdAt.getTime(),
        entry.expiresAt?.getTime() ?? null,
        entry.clicks,
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new DuplicateCodeError(entry.code);
      throw err;
    }
  }

  async findByCode(code: string): Promise<ShortUrl | null> {
    const row = this.findStmt.get(code) as ShortUrlRow | undefined;
    return row ? toEntity(row) : null;
  }

  async incrementClicks(code: string): Promise<void> {
    this.incrementStmt.run(code);
  }
}

function toEntity(row: ShortUrlRow): ShortUrl {
  return {
    code: row.code,
    originalUrl: row.original_url,
    createdAt: new Date(row.created_at),
    expiresAt: row.expires_at === null ? null : new Date(row.expires_at),
    clicks: row.clicks,
  };
}
