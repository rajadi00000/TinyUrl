import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Platform } from '../src/platform.js';
import { createTestPlatform, createWebDist, SPA_SHELL } from './support/platform.js';

let platform: Platform | undefined;
const web = createWebDist();

afterEach(async () => {
  await platform?.dispose();
  platform = undefined;
});
afterAll(() => web.cleanup());

async function boot(env: Record<string, string> = {}) {
  platform = await createTestPlatform({ WEB_DIST_DIR: web.dir, ...env });
  return platform;
}

describe('platform', () => {
  it('reports liveness and readiness', async () => {
    const { app } = await boot();
    expect((await request(app).get('/health')).body).toEqual({ status: 'ok' });
    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(200);
    expect(ready.body).toMatchObject({ status: 'ready', checks: { database: 'ok' } });
  });

  it('reports not ready when the database is down', async () => {
    const p = await boot();
    await p.db.close();
    const ready = await request(p.app).get('/ready');
    expect([ready.status, ready.body.checks.database]).toEqual([503, 'fail']);
    p.db.close = async () => {};
  });

  it('serves Prometheus metrics only with the token', async () => {
    const { app } = await boot({ METRICS_TOKEN: 'a-long-metrics-token' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com' }).expect(201);

    expect((await request(app).get('/metrics')).status).toBe(401);
    const res = await request(app).get('/metrics').set('Authorization', 'Bearer a-long-metrics-token');
    expect(res.status).toBe(200);
    expect(res.text).toContain('links_created_total{owner="anonymous"} 1');
    expect(res.text).toMatch(/http_request_duration_seconds_count\{[^}]*route="\/api\/v1\/links\/"/);
  });

  it('does not expose /metrics without a configured token', async () => {
    const { app } = await boot();
    const res = await request(app).get('/metrics');
    expect(res.text).not.toContain('http_request_duration_seconds');
  });

  it('assigns request ids, honouring a valid incoming one', async () => {
    const { app } = await boot();
    expect((await request(app).get('/health')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect((await request(app).get('/health').set('X-Request-Id', 'trace-abc-123')).headers['x-request-id']).toBe('trace-abc-123');
  });

  it('serves the SPA shell for app routes and JSON 404 for unknown API paths', async () => {
    const { app } = await boot();
    for (const path of ['/', '/sign-in', '/admin']) {
      const res = await request(app).get(path).set('Accept', 'text/html');
      expect([res.status, res.text], path).toEqual([200, SPA_SHELL]);
    }
    const api = await request(app).get('/api/v1/unknown');
    expect([api.status, api.body.error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('returns 400 for malformed JSON', async () => {
    const { app } = await boot();
    const res = await request(app).post('/api/v1/links').set('Content-Type', 'application/json').send('{"url":');
    expect([res.status, res.body.error.code]).toEqual([400, 'BAD_REQUEST']);
  });

  it('redirects page requests to an externally hosted web app', async () => {
    const { app } = await boot({ WEB_DIST_DIR: join(web.dir, 'missing'), WEB_APP_URL: 'https://user.github.io/repo/' });
    expect((await request(app).get('/').set('Accept', 'text/html')).headers.location).toBe('https://user.github.io/repo/');
    expect((await request(app).get('/nope123').set('Accept', 'text/html')).headers.location).toBe(
      'https://user.github.io/repo/not-found',
    );
  });
});

describe('cross-origin', () => {
  const ORIGIN = 'https://user.github.io';

  it('allows configured origins with credentials, including on body-parser errors', async () => {
    const { app } = await boot({ CORS_ORIGINS: ORIGIN });
    const preflight = await request(app)
      .options('/api/v1/links')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const malformed = await request(app).post('/api/v1/links').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"url":');
    expect([malformed.status, malformed.headers['access-control-allow-origin']]).toEqual([400, ORIGIN]);
    const oversized = await request(app).post('/api/v1/links').set('Origin', ORIGIN).send({ url: `https://a.com/${'x'.repeat(11_000)}` });
    expect([oversized.status, oversized.headers['access-control-allow-origin']]).toEqual([413, ORIGIN]);
  });

  it('blocks state-changing requests from untrusted origins (CSRF)', async () => {
    const { app } = await boot({ CORS_ORIGINS: ORIGIN });
    const evil = await request(app).post('/api/v1/links').set('Origin', 'https://evil.example').send({ url: 'https://a.com' });
    expect([evil.status, evil.body.error.code]).toEqual([403, 'FORBIDDEN']);
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();

    await request(app).post('/api/v1/links').set('Origin', ORIGIN).send({ url: 'https://a.com' }).expect(201);
    await request(app).post('/api/v1/links').set('Origin', 'http://sho.rt').send({ url: 'https://a.com' }).expect(201);
    await request(app).get('/api/v1/links/abc1234').set('Origin', 'https://evil.example').expect(404);
  });
});
