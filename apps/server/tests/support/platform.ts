import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import pg from 'pg';
import { loadConfig } from '../../src/config/env.js';
import { openDatabase, type Database } from '../../src/core/db/database.js';
import { ScryptPasswordHasher } from '../../src/modules/auth/infrastructure/ScryptPasswordHasher.js';
import { createPlatform, type Platform } from '../../src/platform.js';

export const BASE_URL = 'http://sho.rt';
export const SPA_SHELL = '<!doctype html><div id="root"></div>';

export function createWebDist(): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'web-dist-'));
  writeFileSync(join(dir, 'index.html'), SPA_SHELL);
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Database for a test: in-memory PGlite by default, or an isolated schema on real Postgres when
 * TEST_DATABASE_URL is set (CI does this, so the `pg` adapter and advisory locks are exercised too).
 */
export async function testDatabaseUrl(): Promise<{ env: Record<string, string>; cleanup(): Promise<void> }> {
  const root = process.env.TEST_DATABASE_URL;
  if (!root) return { env: { PGLITE_DATA_DIR: 'memory://' }, cleanup: async () => {} };

  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: root });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();

  const url = new URL(root);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return {
    env: { DATABASE_URL: url.toString() },
    async cleanup() {
      const client = new pg.Client({ connectionString: root });
      await client.connect();
      await client.query(`DROP SCHEMA ${schema} CASCADE`);
      await client.end();
    },
  };
}

export async function openTestDatabase(): Promise<{ db: Database; cleanup(): Promise<void> }> {
  const target = await testDatabaseUrl();
  const db = await openDatabase({
    url: target.env.DATABASE_URL,
    poolMax: 4,
    pgliteDataDir: target.env.PGLITE_DATA_DIR ?? 'memory://',
  });
  return {
    db,
    async cleanup() {
      await db.close();
      await target.cleanup();
    },
  };
}

/** A full platform with clicks written immediately. Uses Redis only when TEST_REDIS_URL is set. */
export async function createTestPlatform(env: Record<string, string> = {}): Promise<Platform> {
  const database = await testDatabaseUrl();
  const redis = process.env.TEST_REDIS_URL
    ? { REDIS_URL: process.env.TEST_REDIS_URL, REDIS_KEY_PREFIX: `test:${randomUUID()}:` }
    : {};
  const platform = await createPlatform(
    loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      BASE_URL,
      WEB_DIST_DIR: join(tmpdir(), 'no-web-dist'),
      LINK_CLICK_FLUSH_MS: '0',
      ...database.env,
      ...redis,
      ...env,
    }),
  );
  const dispose = platform.dispose.bind(platform);
  platform.dispose = async () => {
    await dispose();
    await database.cleanup();
  };
  return platform;
}

export async function signUp(platform: Platform, email = 'user@example.com', password = 'correct horse battery') {
  const agent = request.agent(platform.app);
  const res = await agent.post('/api/v1/auth/sign-up').send({ email, password });
  if (res.status !== 201) throw new Error(`sign-up failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.user as { id: string; email: string } };
}

export async function makeAdmin(platform: Platform, email: string) {
  await platform.db.query("UPDATE users SET role = 'admin' WHERE email = $1", [email]);
}

/** Inserts a user directly (bypassing sign-up checks such as CAPTCHA) and signs in. */
export async function createUserAndSignIn(platform: Platform, email = 'user@example.com', password = 'correct horse battery') {
  const hash = await new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1 }).hash(password);
  await platform.db.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [randomUUID(), email, hash]);
  const agent = request.agent(platform.app);
  await agent.post('/api/v1/auth/sign-in').send({ email, password }).expect(200);
  return agent;
}
