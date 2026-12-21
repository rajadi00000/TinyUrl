import { assertValidAlias, isReservedCode } from '../domain/code.js';
import {
  AliasTakenError,
  ShortUrlExpiredError,
  ShortUrlNotFoundError,
} from '../domain/errors.js';
import { isExpired, type ShortUrl } from '../domain/ShortUrl.js';
import { normalizeTargetUrl } from '../domain/url.js';
import type { CodeGenerator } from './ports/CodeGenerator.js';
import { DuplicateCodeError, type ShortUrlRepository } from './ports/ShortUrlRepository.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ShortenInput {
  url: string;
  alias?: string | undefined;
  expiresInDays?: number | undefined;
}

export interface ShortUrlServiceDeps {
  repository: ShortUrlRepository;
  codeGenerator: CodeGenerator;
  /** Hosts that must not be shortened (e.g. our own domain, to prevent redirect loops). */
  blockedHosts?: readonly string[];
  clock?: () => Date;
  maxGenerationAttempts?: number;
}

export class ShortUrlService {
  private readonly repository: ShortUrlRepository;
  private readonly codeGenerator: CodeGenerator;
  private readonly blockedHosts: readonly string[];
  private readonly clock: () => Date;
  private readonly maxGenerationAttempts: number;

  constructor(deps: ShortUrlServiceDeps) {
    this.repository = deps.repository;
    this.codeGenerator = deps.codeGenerator;
    this.blockedHosts = deps.blockedHosts ?? [];
    this.clock = deps.clock ?? (() => new Date());
    this.maxGenerationAttempts = deps.maxGenerationAttempts ?? 5;
  }

  async shorten(input: ShortenInput): Promise<ShortUrl> {
    const originalUrl = normalizeTargetUrl(input.url, this.blockedHosts);
    const createdAt = this.clock();
    const expiresAt = input.expiresInDays
      ? new Date(createdAt.getTime() + input.expiresInDays * DAY_MS)
      : null;
    const build = (code: string): ShortUrl => ({ code, originalUrl, createdAt, expiresAt, clicks: 0 });

    if (input.alias) {
      assertValidAlias(input.alias);
      const entry = build(input.alias);
      try {
        await this.repository.create(entry);
      } catch (err) {
        if (err instanceof DuplicateCodeError) throw new AliasTakenError(input.alias);
        throw err;
      }
      return entry;
    }

    for (let attempt = 0; attempt < this.maxGenerationAttempts; attempt++) {
      const code = this.codeGenerator.generate();
      if (isReservedCode(code)) continue;
      const entry = build(code);
      try {
        await this.repository.create(entry);
        return entry;
      } catch (err) {
        if (!(err instanceof DuplicateCodeError)) throw err;
      }
    }
    throw new Error(`Could not allocate a unique short code after ${this.maxGenerationAttempts} attempts.`);
  }

  /** Returns the destination URL and records a click. */
  async resolve(code: string): Promise<string> {
    const entry = await this.getStats(code);
    if (isExpired(entry, this.clock())) {
      throw new ShortUrlExpiredError(code);
    }
    await this.repository.incrementClicks(code);
    return entry.originalUrl;
  }

  async getStats(code: string): Promise<ShortUrl> {
    const entry = await this.repository.findByCode(code);
    if (!entry) throw new ShortUrlNotFoundError(code);
    return entry;
  }
}
