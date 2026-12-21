export interface ShortUrl {
  readonly code: string;
  readonly originalUrl: string;
  readonly createdAt: Date;
  readonly expiresAt: Date | null;
  readonly clicks: number;
}

export function isExpired(entry: ShortUrl, now: Date): boolean {
  return entry.expiresAt !== null && entry.expiresAt.getTime() <= now.getTime();
}
