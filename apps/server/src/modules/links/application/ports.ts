import type { LinkStatus } from '@app/contracts';
import type { LinkReport, ShortUrl } from '../domain/ShortUrl.js';

/** Thrown by repositories when a code is already stored. */
export class DuplicateCodeError extends Error {
  constructor(readonly shortCode: string) {
    super(`Short code "${shortCode}" already exists.`);
    this.name = 'DuplicateCodeError';
  }
}

export interface ClickCount {
  code: string;
  /** UTC day, YYYY-MM-DD. */
  day: string;
  count: number;
}

export interface LinkCursor {
  createdAt: Date;
  code: string;
}

export interface ShortUrlRepository {
  /** @throws DuplicateCodeError */
  create(entry: ShortUrl): Promise<void>;
  findByCode(code: string): Promise<ShortUrl | null>;
  /** Newest first. */
  listByOwner(ownerId: string, page: { limit: number; after?: LinkCursor }): Promise<ShortUrl[]>;
  /** Adds to both the running total and the per-day aggregate. Unknown codes are ignored. */
  addClicks(batch: readonly ClickCount[]): Promise<void>;
  dailyClicks(code: string, sinceDay: string): Promise<{ day: string; clicks: number }[]>;
  /** @returns false if the code doesn't exist. */
  setStatus(code: string, status: LinkStatus, reason: string | null): Promise<boolean>;
  /** Deletes up to `limit` links that expired before `cutoff`. */
  deleteExpiredBefore(cutoff: Date, limit: number): Promise<number>;
}

export interface ReportCursor {
  createdAt: Date;
  id: string;
}

export interface ReportRepository {
  create(report: LinkReport): Promise<void>;
  /** Unresolved reports with their link, newest first. */
  listOpen(page: { limit: number; after?: ReportCursor }): Promise<{ report: LinkReport; link: ShortUrl }[]>;
  resolveForCode(code: string, at: Date): Promise<void>;
}

export interface CodeGenerator {
  generate(): string;
}

/** What a redirect needs, small enough to cache. */
export interface RedirectTarget {
  originalUrl: string;
  expiresAt: string | null;
  status: LinkStatus;
}

export interface RedirectCache {
  /** undefined = not cached; null = cached as "does not exist". */
  get(code: string): Promise<RedirectTarget | null | undefined>;
  set(code: string, target: RedirectTarget | null): Promise<void>;
  delete(code: string): Promise<void>;
}

export interface ClickRecorder {
  record(code: string, at: Date): void | Promise<void>;
  /** Persist anything buffered. */
  flush(): Promise<void>;
}

export type SafetyVerdict = { safe: true } | { safe: false; reason: string };

export interface UrlSafetyChecker {
  check(url: URL): Promise<SafetyVerdict>;
}
