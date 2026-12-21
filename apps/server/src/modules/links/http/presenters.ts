import type { ShortUrl } from '../domain/ShortUrl.js';

export interface ShortUrlDto {
  code: string;
  shortUrl: string;
  originalUrl: string;
  createdAt: string;
  expiresAt: string | null;
  clicks: number;
}

export function toShortUrlDto(entry: ShortUrl, baseUrl: string): ShortUrlDto {
  return {
    code: entry.code,
    shortUrl: `${baseUrl}/${entry.code}`,
    originalUrl: entry.originalUrl,
    createdAt: entry.createdAt.toISOString(),
    expiresAt: entry.expiresAt?.toISOString() ?? null,
    clicks: entry.clicks,
  };
}
