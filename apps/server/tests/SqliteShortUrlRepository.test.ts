import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../src/core/db/database.js';
import { DuplicateCodeError } from '../src/modules/links/application/ports/ShortUrlRepository.js';
import { SqliteShortUrlRepository } from '../src/modules/links/infrastructure/repositories/SqliteShortUrlRepository.js';

describe('SqliteShortUrlRepository', () => {
  let db: Database;
  let repo: SqliteShortUrlRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    repo = new SqliteShortUrlRepository(db);
  });
  afterEach(() => db.close());

  const entry = {
    code: 'Abc1234',
    originalUrl: 'https://example.com/',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    expiresAt: new Date('2026-02-01T00:00:00Z'),
    clicks: 0,
  };

  it('round-trips an entry', async () => {
    await repo.create(entry);
    expect(await repo.findByCode('Abc1234')).toEqual(entry);
  });

  it('treats codes as case-sensitive', async () => {
    await repo.create(entry);
    expect(await repo.findByCode('abc1234')).toBeNull();
  });

  it('throws DuplicateCodeError on collisions', async () => {
    await repo.create(entry);
    await expect(repo.create(entry)).rejects.toBeInstanceOf(DuplicateCodeError);
  });

  it('increments clicks', async () => {
    await repo.create({ ...entry, expiresAt: null });
    await repo.incrementClicks(entry.code);
    await repo.incrementClicks(entry.code);
    expect(await repo.findByCode(entry.code)).toMatchObject({ clicks: 2, expiresAt: null });
  });

  it('applies migrations only once', () => {
    expect(() => new SqliteShortUrlRepository(db)).not.toThrow();
    const { count } = db
      .prepare("SELECT COUNT(*) AS count FROM schema_migrations WHERE module = 'links'")
      .get() as { count: number };
    expect(count).toBe(1);
  });
});
