import type { Principal } from '../../../core/auth/principal.js';
import { ForbiddenError } from '../../../core/errors.js';
import { assertValidAlias, isReservedCode } from '../domain/code.js';
import {
  AliasTakenError,
  ShortUrlDisabledError,
  ShortUrlExpiredError,
  ShortUrlNotFoundError,
  UnsafeUrlError,
} from '../domain/errors.js';
import { isExpired, toDay, type ShortUrl } from '../domain/ShortUrl.js';
import { normalizeTargetUrl } from '../domain/url.js';
import {
  DuplicateCodeError,
  type ClickRecorder,
  type CodeGenerator,
  type LinkCursor,
  type RedirectCache,
  type ShortUrlRepository,
  type UrlSafetyChecker,
} from './ports.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ShortenInput {
  url: string;
  alias?: string | undefined;
  expiresInDays?: number | undefined;
  ownerId?: string | null;
}

export interface ShortUrlServiceDeps {
  repository: ShortUrlRepository;
  codeGenerator: CodeGenerator;
  safetyChecker: UrlSafetyChecker;
  redirectCache: RedirectCache;
  clickRecorder: ClickRecorder;
  /** Hosts that must not be shortened (our own domain, to prevent redirect loops). */
  blockedHosts?: readonly string[];
  clock?: () => Date;
  maxGenerationAttempts?: number;
}

export class ShortUrlService {
  private readonly clock: () => Date;

  constructor(private readonly deps: ShortUrlServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  async shorten(input: ShortenInput): Promise<ShortUrl> {
    const url = normalizeTargetUrl(input.url, this.deps.blockedHosts);
    if (input.alias) assertValidAlias(input.alias);

    const verdict = await this.deps.safetyChecker.check(url);
    if (!verdict.safe) throw new UnsafeUrlError();

    const createdAt = this.clock();
    const build = (code: string): ShortUrl => ({
      code,
      originalUrl: url.toString(),
      ownerId: input.ownerId ?? null,
      status: 'active',
      statusReason: null,
      clicks: 0,
      createdAt,
      expiresAt: input.expiresInDays ? new Date(createdAt.getTime() + input.expiresInDays * DAY_MS) : null,
    });

    if (input.alias) {
      const entry = build(input.alias);
      try {
        await this.deps.repository.create(entry);
      } catch (err) {
        if (err instanceof DuplicateCodeError) throw new AliasTakenError(input.alias);
        throw err;
      }
      return this.created(entry);
    }

    const attempts = this.deps.maxGenerationAttempts ?? 5;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const code = this.deps.codeGenerator.generate();
      if (isReservedCode(code)) continue;
      const entry = build(code);
      try {
        await this.deps.repository.create(entry);
        return this.created(entry);
      } catch (err) {
        if (!(err instanceof DuplicateCodeError)) throw err;
      }
    }
    throw new Error(`Could not allocate a unique short code after ${attempts} attempts.`);
  }

  /** Returns the destination URL and records a click. Served from cache when possible. */
  async resolve(code: string): Promise<string> {
    let target = await this.deps.redirectCache.get(code);
    if (target === undefined) {
      const entry = await this.deps.repository.findByCode(code);
      target = entry
        ? { originalUrl: entry.originalUrl, expiresAt: entry.expiresAt?.toISOString() ?? null, status: entry.status }
        : null;
      await this.deps.redirectCache.set(code, target);
    }

    if (!target) throw new ShortUrlNotFoundError(code);
    if (target.status === 'disabled') throw new ShortUrlDisabledError(code);
    const now = this.clock();
    if (isExpired(target.expiresAt ? new Date(target.expiresAt) : null, now)) throw new ShortUrlExpiredError(code);

    await this.deps.clickRecorder.record(code, now);
    return target.originalUrl;
  }

  async getLink(code: string): Promise<ShortUrl> {
    const entry = await this.deps.repository.findByCode(code);
    if (!entry) throw new ShortUrlNotFoundError(code);
    return entry;
  }

  listOwned(ownerId: string, page: { limit: number; after?: LinkCursor }): Promise<ShortUrl[]> {
    return this.deps.repository.listByOwner(ownerId, page);
  }

  /** Per-day clicks for the last `days` days (zero-filled). Owner or admin only. */
  async dailyClicks(code: string, principal: Principal, days = 30): Promise<{ day: string; clicks: number }[]> {
    const entry = await this.getLink(code);
    if (principal.role !== 'admin' && entry.ownerId !== principal.userId) throw new ForbiddenError();

    const today = this.clock();
    const since = toDay(new Date(today.getTime() - (days - 1) * DAY_MS));
    const counts = new Map((await this.deps.repository.dailyClicks(code, since)).map((d) => [d.day, d.clicks]));
    return Array.from({ length: days }, (_, i) => {
      const day = toDay(new Date(today.getTime() - (days - 1 - i) * DAY_MS));
      return { day, clicks: counts.get(day) ?? 0 };
    });
  }

  /** Deletes links that expired more than `retentionDays` ago, in batches. */
  async cleanupExpired(retentionDays: number, batchSize = 500): Promise<number> {
    const cutoff = new Date(this.clock().getTime() - retentionDays * DAY_MS);
    let total = 0;
    for (;;) {
      const deleted = await this.deps.repository.deleteExpiredBefore(cutoff, batchSize);
      total += deleted;
      if (deleted < batchSize) return total;
    }
  }

  private async created(entry: ShortUrl): Promise<ShortUrl> {
    // Drop any cached "does not exist" for this code.
    await this.deps.redirectCache.delete(entry.code);
    return entry;
  }
}
