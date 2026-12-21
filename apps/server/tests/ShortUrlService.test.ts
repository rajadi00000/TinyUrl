import { describe, expect, it } from 'vitest';
import { ShortUrlService } from '../src/modules/links/application/ShortUrlService.js';
import type { CodeGenerator } from '../src/modules/links/application/ports/CodeGenerator.js';
import {
  AliasTakenError,
  InvalidAliasError,
  InvalidUrlError,
  ShortUrlExpiredError,
  ShortUrlNotFoundError,
} from '../src/modules/links/domain/errors.js';
import { InMemoryShortUrlRepository } from './support/InMemoryShortUrlRepository.js';

function sequenceGenerator(...codes: string[]): CodeGenerator {
  let i = 0;
  return { generate: () => codes[Math.min(i++, codes.length - 1)]! };
}

function setup(opts: { codes?: string[]; now?: () => Date } = {}) {
  const repository = new InMemoryShortUrlRepository();
  const service = new ShortUrlService({
    repository,
    codeGenerator: sequenceGenerator(...(opts.codes ?? ['abc1234', 'def5678', 'ghi9012'])),
    blockedHosts: ['short.test'],
    clock: opts.now,
  });
  return { repository, service };
}

describe('ShortUrlService.shorten', () => {
  it('creates a short url with a generated code', async () => {
    const { service } = setup();
    const entry = await service.shorten({ url: 'https://example.com/path?q=1' });
    expect(entry).toMatchObject({ code: 'abc1234', originalUrl: 'https://example.com/path?q=1', clicks: 0 });
    expect(entry.expiresAt).toBeNull();
  });

  it('assumes https for bare hosts', async () => {
    const { service } = setup();
    const entry = await service.shorten({ url: 'example.com/page' });
    expect(entry.originalUrl).toBe('https://example.com/page');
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
    const { service } = setup();
    await expect(service.shorten({ url })).rejects.toBeInstanceOf(InvalidUrlError);
  });

  it('retries when a generated code collides', async () => {
    const { service } = setup({ codes: ['same111', 'same111', 'other22'] });
    await service.shorten({ url: 'https://a.com' });
    const second = await service.shorten({ url: 'https://b.com' });
    expect(second.code).toBe('other22');
  });

  it('skips reserved generated codes', async () => {
    const { service } = setup({ codes: ['api', 'okcode1'] });
    expect((await service.shorten({ url: 'https://a.com' })).code).toBe('okcode1');
  });

  it('gives up after max attempts', async () => {
    const { service } = setup({ codes: ['same111'] });
    await service.shorten({ url: 'https://a.com' });
    await expect(service.shorten({ url: 'https://b.com' })).rejects.toThrow(/unique short code/);
  });

  it('uses a custom alias', async () => {
    const { service } = setup();
    const entry = await service.shorten({ url: 'https://a.com', alias: 'my-link' });
    expect(entry.code).toBe('my-link');
  });

  it('rejects a taken alias', async () => {
    const { service } = setup();
    await service.shorten({ url: 'https://a.com', alias: 'my-link' });
    await expect(service.shorten({ url: 'https://b.com', alias: 'my-link' })).rejects.toBeInstanceOf(AliasTakenError);
  });

  it.each(['ab', 'has space', 'API', 'x'.repeat(33), 'bad/slash'])('rejects invalid alias %j', async (alias) => {
    const { service } = setup();
    await expect(service.shorten({ url: 'https://a.com', alias })).rejects.toBeInstanceOf(InvalidAliasError);
  });

  it('computes expiry from expiresInDays', async () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const { service } = setup({ now: () => now });
    const entry = await service.shorten({ url: 'https://a.com', expiresInDays: 7 });
    expect(entry.expiresAt?.toISOString()).toBe('2026-01-08T00:00:00.000Z');
  });
});

describe('ShortUrlService.resolve', () => {
  it('returns the original url and counts the click', async () => {
    const { service } = setup();
    const { code } = await service.shorten({ url: 'https://example.com' });
    expect(await service.resolve(code)).toBe('https://example.com/');
    await service.resolve(code);
    expect((await service.getStats(code)).clicks).toBe(2);
  });

  it('throws for unknown codes', async () => {
    const { service } = setup();
    await expect(service.resolve('nope123')).rejects.toBeInstanceOf(ShortUrlNotFoundError);
  });

  it('throws for expired links and does not count the click', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const { service } = setup({ now: () => now });
    const { code } = await service.shorten({ url: 'https://a.com', expiresInDays: 1 });
    now = new Date('2026-01-02T00:00:00Z');
    await expect(service.resolve(code)).rejects.toBeInstanceOf(ShortUrlExpiredError);
    expect((await service.getStats(code)).clicks).toBe(0);
  });
});
