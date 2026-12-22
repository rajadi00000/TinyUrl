import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Platform } from '../src/platform.js';
import { BASE_URL, createTestPlatform, createUserAndSignIn, createWebDist, makeAdmin, signUp, SPA_SHELL } from './support/platform.js';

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

describe('links API', () => {
  it('creates, redirects and reports stats', async () => {
    const { app } = await boot();
    const created = await request(app).post('/api/v1/links').send({ url: 'https://example.com/x' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ shortUrl: `${BASE_URL}/${created.body.code}`, status: 'active' });
    expect(created.headers.location).toBe(created.body.shortUrl);

    const redirect = await request(app).get(`/${created.body.code}`);
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe('https://example.com/x');

    const stats = await request(app).get(`/api/v1/links/${created.body.code}`);
    expect(stats.body).toMatchObject({ originalUrl: 'https://example.com/x', clicks: 1 });
  });

  it('maps domain errors to status codes', async () => {
    const { app } = await boot({ LINK_BLOCKED_DOMAINS: 'evil.example' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com', alias: 'promo' }).expect(201);

    const taken = await request(app).post('/api/v1/links').send({ url: 'https://b.com', alias: 'promo' });
    expect([taken.status, taken.body.error.code]).toEqual([409, 'ALIAS_TAKEN']);
    const invalid = await request(app).post('/api/v1/links').send({ url: 'javascript:alert(1)' });
    expect([invalid.status, invalid.body.error.code]).toEqual([400, 'INVALID_URL']);
    const unsafe = await request(app).post('/api/v1/links').send({ url: 'https://login.evil.example/' });
    expect([unsafe.status, unsafe.body.error.code]).toEqual([400, 'UNSAFE_URL']);
    const schema = await request(app).post('/api/v1/links').send({ url: 'https://a.com', expiresInDays: 0 });
    expect([schema.status, schema.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('serves the app shell with 404 for unknown codes, JSON 404 via the API', async () => {
    const { app } = await boot();
    const page = await request(app).get('/nope123').set('Accept', 'text/html');
    expect([page.status, page.text]).toEqual([404, SPA_SHELL]);
    const api = await request(app).get('/api/v1/links/nope123');
    expect([api.status, api.body.error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('requires a human check for anonymous creation when Turnstile is configured', async () => {
    const p = await boot({ TURNSTILE_SECRET_KEY: 'test-secret' });
    const anonymous = await request(p.app).post('/api/v1/links').send({ url: 'https://a.com' });
    expect([anonymous.status, anonymous.body.error.code]).toEqual([403, 'HUMAN_VERIFICATION_FAILED']);
    const signUpWithoutCheck = await request(p.app).post('/api/v1/auth/sign-up').send({ email: 'b@example.com', password: 'correct horse battery' });
    expect(signUpWithoutCheck.status).toBe(403);

    const agent = await createUserAndSignIn(p);
    await agent.post('/api/v1/links').send({ url: 'https://a.com' }).expect(201);
  });

  it('rate limits link creation', async () => {
    const { app } = await boot({ LINK_RATE_LIMIT_MAX: '2' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    const res = await request(app).post('/api/v1/links').send({ url: 'https://a.com' });
    expect([res.status, res.body.error.code]).toEqual([429, 'RATE_LIMITED']);
  });
});

describe('ownership', () => {
  it('lists my links and shows daily clicks only to me', async () => {
    const p = await boot();
    const alice = await signUp(p, 'alice@example.com');
    const bob = await signUp(p, 'bob@example.com');

    const { body: link } = await alice.agent.post('/api/v1/links').send({ url: 'https://a.com' }).expect(201);
    await request(p.app).post('/api/v1/links').send({ url: 'https://anon.com' }).expect(201);
    await request(p.app).get(`/${link.code}`).expect(302);

    const mine = await alice.agent.get('/api/v1/links').expect(200);
    expect(mine.body.items.map((l: { code: string }) => l.code)).toEqual([link.code]);
    expect((await bob.agent.get('/api/v1/links')).body.items).toEqual([]);
    expect((await request(p.app).get('/api/v1/links')).status).toBe(401);

    const clicks = await alice.agent.get(`/api/v1/links/${link.code}/clicks`).expect(200);
    expect(clicks.body.days).toHaveLength(30);
    expect(clicks.body.days.at(-1).clicks).toBe(1);
    expect((await bob.agent.get(`/api/v1/links/${link.code}/clicks`)).status).toBe(403);
  });

  it('paginates with a cursor', async () => {
    const p = await boot();
    const { agent } = await signUp(p);
    for (const n of [1, 2, 3]) await agent.post('/api/v1/links').send({ url: `https://${n}.com` }).expect(201);

    const first = await agent.get('/api/v1/links?limit=2').expect(200);
    expect(first.body.items).toHaveLength(2);
    const second = await agent.get(`/api/v1/links?limit=2&cursor=${first.body.nextCursor}`).expect(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.nextCursor).toBeNull();
    expect((await agent.get('/api/v1/links?cursor=garbage')).status).toBe(400);
  });
});

describe('moderation', () => {
  it('reports a link, lets an admin disable it, and stops redirects immediately', async () => {
    const p = await boot();
    const { body: link } = await request(p.app).post('/api/v1/links').send({ url: 'https://phish.example' }).expect(201);
    await request(p.app).get(`/${link.code}`).expect(302); // warms the redirect cache

    await request(p.app).post(`/api/v1/links/${link.code}/reports`).send({ reason: 'phishing', details: 'fake bank' }).expect(202);

    const user = await signUp(p, 'user@example.com');
    expect((await user.agent.get('/api/v1/links/reports')).status).toBe(403);

    const admin = await signUp(p, 'admin@example.com');
    await makeAdmin(p, 'admin@example.com');
    const reports = await admin.agent.get('/api/v1/links/reports').expect(200);
    expect(reports.body.items).toHaveLength(1);
    expect(reports.body.items[0]).toMatchObject({ reason: 'phishing', details: 'fake bank', link: { code: link.code } });

    const disabled = await admin.agent.patch(`/api/v1/links/${link.code}/status`).send({ status: 'disabled', reason: 'phishing' });
    expect(disabled.body.status).toBe('disabled');
    expect((await request(p.app).get(`/${link.code}`).set('Accept', 'text/html')).status).toBe(410);
    expect((await admin.agent.get('/api/v1/links/reports')).body.items).toEqual([]);

    await admin.agent.patch(`/api/v1/links/${link.code}/status`).send({ status: 'active' }).expect(200);
    await request(p.app).get(`/${link.code}`).expect(302);
  });
});
