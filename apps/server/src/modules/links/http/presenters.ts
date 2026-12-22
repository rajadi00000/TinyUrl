import type { LinkDto, LinkReportDto } from '@app/contracts';
import { ValidationError } from '../../../core/errors.js';
import type { LinkReport, ShortUrl } from '../domain/ShortUrl.js';

export function toLinkDto(entry: ShortUrl, baseUrl: string): LinkDto {
  return {
    code: entry.code,
    shortUrl: `${baseUrl}/${entry.code}`,
    originalUrl: entry.originalUrl,
    createdAt: entry.createdAt.toISOString(),
    expiresAt: entry.expiresAt?.toISOString() ?? null,
    clicks: entry.clicks,
    status: entry.status,
  };
}

export function toReportDto(report: LinkReport, link: ShortUrl, baseUrl: string): LinkReportDto {
  return {
    id: report.id,
    reason: report.reason,
    details: report.details,
    createdAt: report.createdAt.toISOString(),
    link: toLinkDto(link, baseUrl),
  };
}

/** Opaque keyset-pagination cursor: (timestamp, tiebreaker id). */
export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): { createdAt: Date; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as unknown[];
    const date = new Date(String(createdAt));
    if (typeof id === 'string' && !Number.isNaN(date.getTime())) return { createdAt: date, id };
  } catch {
    // fall through
  }
  throw new ValidationError('Invalid page cursor.');
}
