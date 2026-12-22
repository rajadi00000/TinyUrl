import { describe, expect, it, vi } from 'vitest';
import { MemoryCache } from '../src/core/cache/cache.js';
import { runMigrations } from '../src/core/db/migrations.js';
import { HumanVerificationError } from '../src/core/errors.js';
import { createLogger } from '../src/core/observability/logger.js';
import { TurnstileVerifier } from '../src/core/security/humanVerifier.js';
import type { ClickCount, ShortUrlRepository } from '../src/modules/links/application/ports.js';
import { BufferedClickRecorder } from '../src/modules/links/infrastructure/clicks/ClickRecorders.js';
import {
  CompositeSafetyChecker,
  DomainBlocklistChecker,
  GoogleSafeBrowsingChecker,
} from '../src/modules/links/infrastructure/safety/SafetyCheckers.js';
import { ScryptPasswordHasher } from '../src/modules/auth/infrastructure/ScryptPasswordHasher.js';
import { moduleDefinitions } from '../src/modules/registry.js';
import { openTestDatabase } from './support/platform.js';

const logger = createLogger({ level: 'silent', pretty: false });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('MemoryCache', () => {
  it('expires entries and evicts the least recently used', async () => {
    let now = 0;
    const cache = new MemoryCache(2, () => now);
    await cache.set('a', 1, 10);
    await cache.set('b', 2, 10);
    await cache.get('a');
    await cache.set('c', 3, 10);
    expect([await cache.get('a'), await cache.get('b'), await cache.get('c')]).toEqual([1, undefined, 3]);
    now = 10_000;
    expect(await cache.get('a')).toBeUndefined();
  });
});

describe('BufferedClickRecorder', () => {
  function fakeRepository() {
    const writes: ClickCount[][] = [];
    let fail = false;
    const repository = {
      addClicks: vi.fn(async (batch: readonly ClickCount[]) => {
        if (fail) throw new Error('db down');
        writes.push([...batch]);
      }),
    } as unknown as ShortUrlRepository;
    return { repository, writes, setFail: (v: boolean) => (fail = v) };
  }

  it('aggregates clicks per code and day into one write', async () => {
    const { repository, writes } = fakeRepository();
    const recorder = new BufferedClickRecorder(repository, logger);
    const day1 = new Date('2026-01-01T10:00:00Z');
    recorder.record('abc', day1);
    recorder.record('abc', day1);
    recorder.record('abc', new Date('2026-01-02T10:00:00Z'));
    recorder.record('xyz', day1);
    await recorder.flush();
    expect(writes).toEqual([
      [
        { code: 'abc', day: '2026-01-01', count: 2 },
        { code: 'abc', day: '2026-01-02', count: 1 },
        { code: 'xyz', day: '2026-01-01', count: 1 },
      ],
    ]);
    await recorder.flush();
    expect(writes).toHaveLength(1);
  });

  it('keeps counts for the next flush when a write fails', async () => {
    const { repository, writes, setFail } = fakeRepository();
    const recorder = new BufferedClickRecorder(repository, logger);
    const at = new Date('2026-01-01T00:00:00Z');
    recorder.record('abc', at);
    setFail(true);
    await recorder.flush();
    recorder.record('abc', at);
    setFail(false);
    await recorder.flush();
    expect(writes).toEqual([[{ code: 'abc', day: '2026-01-01', count: 2 }]]);
  });
});

describe('safety checkers', () => {
  it('blocks listed domains and their subdomains only', async () => {
    const checker = new DomainBlocklistChecker(['evil.example']);
    expect((await checker.check(new URL('https://evil.example/x'))).safe).toBe(false);
    expect((await checker.check(new URL('https://a.b.evil.example'))).safe).toBe(false);
    expect((await checker.check(new URL('https://notevil.example'))).safe).toBe(true);
  });

  it('uses Safe Browsing matches and fails open on errors', async () => {
    const match = new GoogleSafeBrowsingChecker('key', logger, async () => json({ matches: [{ threatType: 'MALWARE' }] }));
    expect(await match.check(new URL('https://a.com'))).toEqual({ safe: false, reason: 'MALWARE' });
    const clean = new GoogleSafeBrowsingChecker('key', logger, async () => json({}));
    expect((await clean.check(new URL('https://a.com'))).safe).toBe(true);
    const down = new GoogleSafeBrowsingChecker('key', logger, async () => {
      throw new Error('network');
    });
    expect((await down.check(new URL('https://a.com'))).safe).toBe(true);
  });

  it('returns the first unsafe verdict', async () => {
    const composite = new CompositeSafetyChecker([
      new DomainBlocklistChecker([]),
      new DomainBlocklistChecker(['bad.com']),
    ]);
    expect((await composite.check(new URL('https://bad.com'))).safe).toBe(false);
  });
});

describe('TurnstileVerifier', () => {
  it('accepts valid tokens and fails closed otherwise', async () => {
    const ok = new TurnstileVerifier('secret', logger, async () => json({ success: true }));
    await expect(ok.verify('token', '1.2.3.4')).resolves.toBeUndefined();
    await expect(ok.verify(undefined, undefined)).rejects.toBeInstanceOf(HumanVerificationError);
    const rejected = new TurnstileVerifier('secret', logger, async () => json({ success: false }));
    await expect(rejected.verify('token', undefined)).rejects.toBeInstanceOf(HumanVerificationError);
    const down = new TurnstileVerifier('secret', logger, async () => {
      throw new Error('network');
    });
    await expect(down.verify('token', undefined)).rejects.toBeInstanceOf(HumanVerificationError);
  });
});

describe('ScryptPasswordHasher', () => {
  it('verifies the right password only', async () => {
    const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1 });
    const hash = await hasher.hash('correct horse battery');
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$/);
    expect(await hasher.verify('correct horse battery', hash)).toBe(true);
    expect(await hasher.verify('wrong', hash)).toBe(false);
    expect(await hasher.verify('x', 'not-a-hash')).toBe(false);
  });
});

describe('migrations', () => {
  it('apply once, even when run concurrently', async () => {
    const { db, cleanup } = await openTestDatabase();
    try {
      const [first, second] = await Promise.all([runMigrations(db, moduleDefinitions), runMigrations(db, moduleDefinitions)]);
      expect([...first, ...second].sort()).toEqual(['auth#1', 'links#1']);
      expect(await runMigrations(db, moduleDefinitions)).toEqual([]);
    } finally {
      await cleanup();
    }
  });
});
