import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryCache } from '../src/core/cache/cache.js';
import type { Database } from '../src/core/db/database.js';
import { runMigrations } from '../src/core/db/migrations.js';
import { ShortUrlService } from '../src/modules/links/application/ShortUrlService.js';
import type { CodeGenerator, UrlSafetyChecker } from '../src/modules/links/application/ports.js';
import {
  AliasTakenError,
  InvalidAliasError,
  InvalidUrlError,
  ShortUrlDisabledError,
  ShortUrlExpiredError,
  ShortUrlNotFoundError,
  UnsafeUrlError,
} from '../src/modules/links/domain/errors.js';
import { ForbiddenError } from '../src/core/errors.js';
import { CacheRedirectCache } from '../src/modules/links/infrastructure/cache/CacheRedirectCache.js';
import { DirectClickRecorder } from '../src/modules/links/infrastructure/clicks/ClickRecorders.js';
import { SqlShortUrlRepository } from '../src/modules/links/infrastructure/repositories/SqlRepositories.js';
import { moduleDefinitions } from '../src/modules/registry.js';
import { createLogger } from '../src/core/observability/logger.js';
import { openTestDatabase } from './support/platform.js';

const logger = createLogger({ level: 'silent', pretty: false });
const OWNER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

let db: Database;
let cleanup: () => Promise<void>;
beforeAll(async () => {
  ({ db, cleanup } = await openTestDatabase());
  await runMigrations(db, moduleDefinitions);
});
afterAll(() => cleanup());
beforeEach(() => db.exec('TRUNCATE links CASCADE'));

function sequence(...codes: string[]): CodeGenerator {
  let i = 0;
  return { generate: () => codes[Math.min(i++, codes.length - 1)]! };
}

const allowAll: UrlSafetyChecker = { check: async () => ({ safe: true }) };

function setup(opts: { codes?: string[]; now?: () => Date; safety?: UrlSafetyChecker } = {}) {
  const repository = new SqlShortUrlRepository(db);
  const service = new ShortUrlService({
    repository,
    codeGenerator: sequence(...(opts.codes ?? ['abc1234', 'def5678', 'ghi9012'])),
    safetyChecker: opts.safety ?? allowAll,
    redirectCache: new CacheRedirectCache(new MemoryCache(), 300),
    clickRecorder: new DirectClickRecorder(repository, logger),
    blockedHosts: ['short.test'],
    clock: opts.now,
  });
  return { repository, service };
}

describe('shorten', () => {
  it('creates a link with a generated code', async () => {
    const { service } = setup();
    const entry = await service.shorten({ url: 'https://example.com/path?q=1', ownerId: OWNER });
    expect(entry).toMatchObject({ code: 'abc1234', originalUrl: 'https://example.com/path?q=1', ownerId: OWNER, status: 'active' });
    expect(await service.getLink('abc1234')).toEqual(entry);
  });

  it('assumes https for bare hosts', async () => {
    const { service } = setup();
    expect((await service.shorten({ url: 'example.com/page' })).originalUrl).toBe('https://example.com/page');
  });

  it.each([
    ['', 'empty'],
    ['javascript:alert(1)', 'javascript scheme'],
    ['ftp://example.com/file', 'non-http scheme'],
    ['https://user:pass@example.com', 'embedded credentials'],
    ['https://short.test/abc', 'own host'],
    ['not a url', 'garbage'],
    ['localhost', 'bare hostname'],
  ])('rejects %j (%s)', async (url) => {
    await expect(setup().service.shorten({ url })).rejects.toBeInstanceOf(InvalidUrlError);
  });

  it('rejects links the safety checker flags', async () => {
    const { service } = setup({ safety: { check: async () => ({ safe: false, reason: 'MALWARE' }) } });
    await expect(service.shorten({ url: 'https://bad.example' })).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it('retries on collisions and skips reserved codes', async () => {
    const { service } = setup({ codes: ['same111', 'same111', 'admin', 'other22'] });
    await service.shorten({ url: 'https://a.com' });
    expect((await service.shorten({ url: 'https://b.com' })).code).toBe('other22');
  });

  it('gives up after max attempts', async () => {
    const { service } = setup({ codes: ['same111'] });
    await service.shorten({ url: 'https://a.com' });
    await expect(service.shorten({ url: 'https://b.com' })).rejects.toThrow(/unique short code/);
  });

  it('uses custom aliases and rejects taken ones', async () => {
    const { service } = setup();
    expect((await service.shorten({ url: 'https://a.com', alias: 'my-link' })).code).toBe('my-link');
    await expect(service.shorten({ url: 'https://b.com', alias: 'my-link' })).rejects.toBeInstanceOf(AliasTakenError);
  });

  it.each(['ab', 'has space', 'API', 'sign-in', 'x'.repeat(33)])('rejects invalid alias %j', async (alias) => {
    await expect(setup().service.shorten({ url: 'https://a.com', alias })).rejects.toBeInstanceOf(InvalidAliasError);
  });
});

describe('resolve', () => {
  it('returns the target and counts clicks (total and per day)', async () => {
    const now = new Date('2026-03-10T12:00:00Z');
    const { service } = setup({ now: () => now });
    const { code } = await service.shorten({ url: 'https://example.com', ownerId: OWNER });
    expect(await service.resolve(code)).toBe('https://example.com/');
    await service.resolve(code);

    expect((await service.getLink(code)).clicks).toBe(2);
    const days = await service.dailyClicks(code, { userId: OWNER, role: 'user' }, 3);
    expect(days).toEqual([
      { day: '2026-03-08', clicks: 0 },
      { day: '2026-03-09', clicks: 0 },
      { day: '2026-03-10', clicks: 2 },
    ]);
  });

  it('serves repeat lookups from cache', async () => {
    const { service, repository } = setup();
    const { code } = await service.shorten({ url: 'https://example.com' });
    let lookups = 0;
    const original = repository.findByCode.bind(repository);
    repository.findByCode = (c) => (lookups++, original(c));
    await service.resolve(code);
    await service.resolve(code);
    expect(lookups).toBe(1);
  });

  it('forgets a cached "not found" once the code is created', async () => {
    const { service } = setup();
    await expect(service.resolve('my-link')).rejects.toBeInstanceOf(ShortUrlNotFoundError);
    await service.shorten({ url: 'https://example.com', alias: 'my-link' });
    expect(await service.resolve('my-link')).toBe('https://example.com/');
  });

  it('refuses expired links without counting the click', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const { service } = setup({ now: () => now });
    const { code } = await service.shorten({ url: 'https://a.com', expiresInDays: 1 });
    now = new Date('2026-01-02T00:00:00Z');
    await expect(service.resolve(code)).rejects.toBeInstanceOf(ShortUrlExpiredError);
    expect((await service.getLink(code)).clicks).toBe(0);
  });

  it('refuses disabled links', async () => {
    const { service, repository } = setup();
    const { code } = await service.shorten({ url: 'https://a.com' });
    await repository.setStatus(code, 'disabled', 'phishing');
    await expect(service.resolve(code)).rejects.toBeInstanceOf(ShortUrlDisabledError);
  });
});

describe('ownership and maintenance', () => {
  it('lists only the owner’s links, newest first, with keyset pagination', async () => {
    let t = Date.parse('2026-01-01T00:00:00Z');
    const { service } = setup({ codes: ['aaa1111', 'bbb2222', 'ccc3333', 'ddd4444'], now: () => new Date((t += 1000)) });
    await service.shorten({ url: 'https://1.com', ownerId: OWNER });
    await service.shorten({ url: 'https://2.com', ownerId: OWNER });
    await service.shorten({ url: 'https://3.com', ownerId: OTHER });
    await service.shorten({ url: 'https://4.com', ownerId: OWNER });

    const first = await service.listOwned(OWNER, { limit: 2 });
    expect(first.map((l) => l.code)).toEqual(['ddd4444', 'bbb2222']);
    const last = first.at(-1)!;
    const second = await service.listOwned(OWNER, { limit: 2, after: { createdAt: last.createdAt, code: last.code } });
    expect(second.map((l) => l.code)).toEqual(['aaa1111']);
  });

  it('restricts daily clicks to the owner or an admin', async () => {
    const { service } = setup();
    const { code } = await service.shorten({ url: 'https://a.com', ownerId: OWNER });
    await expect(service.dailyClicks(code, { userId: OTHER, role: 'user' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.dailyClicks(code, { userId: OTHER, role: 'admin' })).resolves.toHaveLength(30);
  });

  it('deletes links expired longer than the retention period', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const { service } = setup({ codes: ['old1111', 'new2222', 'keep333'], now: () => now });
    await service.shorten({ url: 'https://a.com', expiresInDays: 1 });
    now = new Date('2026-01-20T00:00:00Z');
    await service.shorten({ url: 'https://b.com', expiresInDays: 1 });
    await service.shorten({ url: 'https://c.com' });
    now = new Date('2026-02-15T00:00:00Z');

    expect(await service.cleanupExpired(30, 1)).toBe(1);
    await expect(service.getLink('old1111')).rejects.toBeInstanceOf(ShortUrlNotFoundError);
    await expect(service.getLink('new2222')).resolves.toBeTruthy();
    await expect(service.getLink('keep333')).resolves.toBeTruthy();
  });
});
