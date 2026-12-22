import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { Platform } from '../src/platform.js';
import { createTestPlatform, signUp } from './support/platform.js';

let platform: Platform | undefined;
afterEach(async () => {
  await platform?.dispose();
  platform = undefined;
});

async function boot(env: Record<string, string> = {}) {
  platform = await createTestPlatform(env);
  return platform;
}

describe('auth API', () => {
  it('signs up with a secure session cookie and reports the session', async () => {
    const p = await boot({ COOKIE_SECURE: 'true' });
    const agent = request.agent(p.app);
    const res = await agent.post('/api/v1/auth/sign-up').send({ email: 'New@Example.com', password: 'correct horse battery' });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'new@example.com', role: 'user' });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^sid=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);

    expect((await request(p.app).get('/api/v1/auth/session')).body).toEqual({ user: null });
  });

  it('signs in, keeps the session, and signs out', async () => {
    const p = await boot();
    await signUp(p, 'a@example.com', 'correct horse battery');
    const agent = request.agent(p.app);

    const wrong = await agent.post('/api/v1/auth/sign-in').send({ email: 'a@example.com', password: 'nope' });
    expect([wrong.status, wrong.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    const unknown = await agent.post('/api/v1/auth/sign-in').send({ email: 'x@example.com', password: 'nope' });
    expect(unknown.body.error.message).toBe(wrong.body.error.message);

    await agent.post('/api/v1/auth/sign-in').send({ email: 'A@example.com', password: 'correct horse battery' }).expect(200);
    expect((await agent.get('/api/v1/auth/session')).body.user.email).toBe('a@example.com');

    await agent.post('/api/v1/auth/sign-out').expect(204);
    expect((await agent.get('/api/v1/auth/session')).body).toEqual({ user: null });
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const p = await boot();
    await signUp(p, 'a@example.com');
    const dup = await request(p.app).post('/api/v1/auth/sign-up').send({ email: 'a@example.com', password: 'correct horse battery' });
    expect([dup.status, dup.body.error.code]).toEqual([409, 'EMAIL_TAKEN']);
    const weak = await request(p.app).post('/api/v1/auth/sign-up').send({ email: 'b@example.com', password: 'short' });
    expect([weak.status, weak.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('expires sessions', async () => {
    const p = await boot();
    const { agent } = await signUp(p);
    await p.db.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
    expect((await agent.get('/api/v1/auth/session')).body).toEqual({ user: null });
  });

  it('rate limits sign-in attempts', async () => {
    const p = await boot({ AUTH_RATE_LIMIT_MAX: '2' });
    const attempt = () => request(p.app).post('/api/v1/auth/sign-in').send({ email: 'a@example.com', password: 'x' });
    await attempt();
    await attempt();
    expect((await attempt()).status).toBe(429);
  });
});
