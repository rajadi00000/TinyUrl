import type { LinkStatus, ReportReason } from '@app/contracts';
import { isUniqueViolation, type Database } from '../../../../core/db/database.js';
import {
  DuplicateCodeError,
  type ClickCount,
  type LinkCursor,
  type ReportCursor,
  type ReportRepository,
  type ShortUrlRepository,
} from '../../application/ports.js';
import type { LinkReport, ShortUrl } from '../../domain/ShortUrl.js';

interface LinkRow {
  code: string;
  original_url: string;
  owner_id: string | null;
  status: LinkStatus;
  status_reason: string | null;
  clicks: string | number;
  created_at: Date | string;
  expires_at: Date | string | null;
}

const LINK_COLUMNS = 'l.code, l.original_url, l.owner_id, l.status, l.status_reason, l.clicks, l.created_at, l.expires_at';

function toShortUrl(row: LinkRow): ShortUrl {
  return {
    code: row.code,
    originalUrl: row.original_url,
    ownerId: row.owner_id,
    status: row.status,
    statusReason: row.status_reason,
    // BIGINT arrives as a string from pg.
    clicks: Number(row.clicks),
    createdAt: new Date(row.created_at),
    expiresAt: row.expires_at === null ? null : new Date(row.expires_at),
  };
}

export class SqlShortUrlRepository implements ShortUrlRepository {
  constructor(private readonly db: Database) {}

  async create(entry: ShortUrl): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO links (code, original_url, owner_id, status, status_reason, clicks, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          entry.code,
          entry.originalUrl,
          entry.ownerId,
          entry.status,
          entry.statusReason,
          entry.clicks,
          entry.createdAt,
          entry.expiresAt,
        ],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new DuplicateCodeError(entry.code);
      throw err;
    }
  }

  async findByCode(code: string): Promise<ShortUrl | null> {
    const { rows } = await this.db.query<LinkRow>(`SELECT ${LINK_COLUMNS} FROM links l WHERE l.code = $1`, [code]);
    return rows[0] ? toShortUrl(rows[0]) : null;
  }

  async listByOwner(ownerId: string, page: { limit: number; after?: LinkCursor }): Promise<ShortUrl[]> {
    const { rows } = await this.db.query<LinkRow>(
      `SELECT ${LINK_COLUMNS} FROM links l
       WHERE l.owner_id = $1
         AND ($2::timestamptz IS NULL OR (l.created_at, l.code) < ($2::timestamptz, $3::text))
       ORDER BY l.created_at DESC, l.code DESC
       LIMIT $4`,
      [ownerId, page.after?.createdAt ?? null, page.after?.code ?? null, page.limit],
    );
    return rows.map(toShortUrl);
  }

  async addClicks(batch: readonly ClickCount[]): Promise<void> {
    if (batch.length === 0) return;
    await this.db.transaction(async (tx) => {
      for (const { code, day, count } of batch) {
        await tx.query('UPDATE links SET clicks = clicks + $2 WHERE code = $1', [code, count]);
        await tx.query(
          `INSERT INTO link_clicks_daily (code, day, clicks)
           SELECT $1, $2::date, $3 WHERE EXISTS (SELECT 1 FROM links WHERE code = $1)
           ON CONFLICT (code, day) DO UPDATE SET clicks = link_clicks_daily.clicks + EXCLUDED.clicks`,
          [code, day, count],
        );
      }
    });
  }

  async dailyClicks(code: string, sinceDay: string): Promise<{ day: string; clicks: number }[]> {
    const { rows } = await this.db.query<{ day: string; clicks: string | number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, clicks FROM link_clicks_daily
       WHERE code = $1 AND day >= $2::date ORDER BY day`,
      [code, sinceDay],
    );
    return rows.map((r) => ({ day: r.day, clicks: Number(r.clicks) }));
  }

  async setStatus(code: string, status: LinkStatus, reason: string | null): Promise<boolean> {
    const { rowCount } = await this.db.query('UPDATE links SET status = $2, status_reason = $3 WHERE code = $1', [
      code,
      status,
      reason,
    ]);
    return rowCount > 0;
  }

  async deleteExpiredBefore(cutoff: Date, limit: number): Promise<number> {
    const { rowCount } = await this.db.query(
      'DELETE FROM links WHERE code IN (SELECT code FROM links WHERE expires_at < $1 LIMIT $2)',
      [cutoff, limit],
    );
    return rowCount;
  }
}

interface ReportRow extends LinkRow {
  report_id: string;
  reason: ReportReason;
  details: string | null;
  reporter_id: string | null;
  reported_at: Date | string;
}

export class SqlReportRepository implements ReportRepository {
  constructor(private readonly db: Database) {}

  async create(report: LinkReport): Promise<void> {
    await this.db.query(
      `INSERT INTO link_reports (id, code, reason, details, reporter_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [report.id, report.code, report.reason, report.details, report.reporterId, report.createdAt],
    );
  }

  async listOpen(page: { limit: number; after?: ReportCursor }) {
    const { rows } = await this.db.query<ReportRow>(
      `SELECT r.id AS report_id, r.reason, r.details, r.reporter_id, r.created_at AS reported_at, ${LINK_COLUMNS}
       FROM link_reports r JOIN links l ON l.code = r.code
       WHERE r.resolved_at IS NULL
         AND ($1::timestamptz IS NULL OR (r.created_at, r.id) < ($1::timestamptz, $2::uuid))
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT $3`,
      [page.after?.createdAt ?? null, page.after?.id ?? null, page.limit],
    );
    return rows.map((row) => ({
      report: {
        id: row.report_id,
        code: row.code,
        reason: row.reason,
        details: row.details,
        reporterId: row.reporter_id,
        createdAt: new Date(row.reported_at),
      },
      link: toShortUrl(row),
    }));
  }

  async resolveForCode(code: string, at: Date): Promise<void> {
    await this.db.query('UPDATE link_reports SET resolved_at = $2 WHERE code = $1 AND resolved_at IS NULL', [code, at]);
  }
}
