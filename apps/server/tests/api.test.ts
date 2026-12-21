import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createPlatform, type Platform } from '../src/platform.js';

const BASE_URL = 'http://sho.rt';
const SPA_SHELL = '<!doctype html><div id="root"></div>';

let webDist: string;
let platform: Platform | undefined;

beforeAll(() => {
  webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
  writeFileSync(join(webDist, 'index.html'), SPA_SHELL);
});
afterAll(() => rmSync(webDist, { recursive: true, force: true }));
afterEach(async () => {
  await platform?.dispose();
  platform = undefined;
});

function buildApp(env: Record<string, string> = {}) {
  platform = createPlatform(
    loadConfig({
      NODE_ENV: 'test',
      BASE_URL,
      DATABASE_PATH: ':memory:',
      WEB_DIST_DIR: webDist,
      ...env,
    }),
  );
  return platform.app;
}

describe('platform', () => {
  it('reports health', async () => {
    const res = await request(buildApp()).get('/health');
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves the SPA shell for app routes', async () => {
    const app = buildApp();
    for (const path of ['/', '/login', '/tools/anything']) {
      const res = await request(app).get(path).set('Accept', 'text/html');
      expect(res.status, path).toBe(200);
      expect(res.text).toBe(SPA_SHELL);
    }
  });

  it('returns JSON 404 for unknown API endpoints', async () => {
    const res = await request(buildApp()).get('/api/v1/unknown');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(buildApp())
      .post('/api/v1/links')
      .set('Content-Type', 'application/json')
      .send('{"url":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('allows configured origins to call the API cross-origin', async () => {
    const app = buildApp({ CORS_ORIGINS: 'https://user.github.io' });

    const preflight = await request(app)
      .options('/api/v1/links')
      .set('Origin', 'https://user.github.io')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://user.github.io');

    const denied = await request(app).get('/api/v1/links/abc1234').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('includes CORS headers on body-parser errors', async () => {
    const app = buildApp({ CORS_ORIGINS: 'https://user.github.io' });

    const malformed = await request(app)
      .post('/api/v1/links')
      .set('Origin', 'https://user.github.io')
      .set('Content-Type', 'application/json')
      .send('{"url":');
    expect(malformed.status).toBe(400);
    expect(malformed.headers['access-control-allow-origin']).toBe('https://user.github.io');

    const oversized = await request(app)
      .post('/api/v1/links')
      .set('Origin', 'https://user.github.io')
      .send({ url: `https://a.com/${'x'.repeat(11_000)}` });
    expect(oversized.status).toBe(413);
    expect(oversized.headers['access-control-allow-origin']).toBe('https://user.github.io');
  });

  it('redirects page requests to an externally hosted web app', async () => {
    const app = buildApp({ WEB_DIST_DIR: join(webDist, 'missing'), WEB_APP_URL: 'https://user.github.io/repo/' });

    const home = await request(app).get('/').set('Accept', 'text/html');
    expect(home.status).toBe(302);
    expect(home.headers.location).toBe('https://user.github.io/repo/');

    const unknown = await request(app).get('/nope123').set('Accept', 'text/html');
    expect(unknown.status).toBe(302);
    expect(unknown.headers.location).toBe('https://user.github.io/repo/not-found');
  });
});

describe('links module', () => {
  it('creates, redirects and reports stats', async () => {
    const app = buildApp();
    const created = await request(app).post('/api/v1/links').send({ url: 'https://example.com/x' });
    expect(created.status).toBe(201);
    expect(created.body.shortUrl).toBe(`${BASE_URL}/${created.body.code}`);
    expect(created.headers.location).toBe(created.body.shortUrl);

    const redirect = await request(app).get(`/${created.body.code}`);
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe('https://example.com/x');

    const stats = await request(app).get(`/api/v1/links/${created.body.code}`);
    expect(stats.body).toMatchObject({ originalUrl: 'https://example.com/x', clicks: 1 });
  });

  it('supports custom aliases and rejects duplicates with 409', async () => {
    const app = buildApp();
    const first = await request(app).post('/api/v1/links').send({ url: 'https://a.com', alias: 'promo' });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/v1/links').send({ url: 'https://b.com', alias: 'promo' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ALIAS_TAKEN');
  });

  it('returns 400 for invalid urls', async () => {
    const res = await request(buildApp()).post('/api/v1/links').send({ url: 'javascript:alert(1)' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_URL');
  });

  it('returns 400 for schema violations', async () => {
    const res = await request(buildApp()).post('/api/v1/links').send({ url: 'https://a.com', expiresInDays: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('serves the SPA shell with 404 for unknown short codes', async () => {
    const res = await request(buildApp()).get('/nope123').set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.text).toBe(SPA_SHELL);
  });

  it('returns JSON 404 for unknown codes via the API', async () => {
    const res = await request(buildApp()).get('/api/v1/links/nope123');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rate limits link creation', async () => {
    const app = buildApp({ LINK_RATE_LIMIT_MAX: '2' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    const res = await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
