import type { LinkStatus, ReportReason } from '@app/contracts';

export interface ShortUrl {
  readonly code: string;
  readonly originalUrl: string;
  readonly ownerId: string | null;
  readonly status: LinkStatus;
  readonly statusReason: string | null;
  readonly clicks: number;
  readonly createdAt: Date;
  readonly expiresAt: Date | null;
}

export interface LinkReport {
  readonly id: string;
  readonly code: string;
  readonly reason: ReportReason;
  readonly details: string | null;
  readonly reporterId: string | null;
  readonly createdAt: Date;
}

export function isExpired(expiresAt: Date | null, now: Date): boolean {
  return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}

/** UTC calendar day, the granularity of click analytics. */
export function toDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}
