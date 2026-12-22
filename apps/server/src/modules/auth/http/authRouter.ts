import { signInRequestSchema, signUpRequestSchema, type SessionDto, type UserDto } from '@app/contracts';
import { Router, type CookieOptions, type Response } from 'express';
import type { RateLimiterFactory } from '../../../core/http/rateLimit.js';
import type { HumanVerifier } from '../../../core/security/humanVerifier.js';
import type { AuthService, IssuedSession } from '../application/AuthService.js';
import type { User } from '../domain/User.js';
import { readCookie, SESSION_COOKIE } from './sessionMiddleware.js';

export interface AuthRouterOptions {
  auth: AuthService;
  rateLimit: RateLimiterFactory;
  limits: { windowMs: number; max: number };
  humanVerifier: HumanVerifier;
  cookieSecure: boolean;
}

const toUserDto = (user: Pick<User, 'id' | 'email' | 'role' | 'createdAt'>): UserDto => ({
  id: user.id,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt.toISOString(),
});

export function createAuthRouter(options: AuthRouterOptions): Router {
  const { auth } = options;
  const router = Router();
  const cookie: CookieOptions = { httpOnly: true, secure: options.cookieSecure, sameSite: 'lax', path: '/' };

  const limiter = options.rateLimit({
    name: 'auth',
    ...options.limits,
    message: 'Too many attempts. Wait a few minutes and try again.',
  });

  const sendSession = (res: Response, status: number, session: IssuedSession) => {
    res
      .status(status)
      .cookie(SESSION_COOKIE, session.token, { ...cookie, expires: session.expiresAt })
      .json({ user: toUserDto(session.user) } satisfies SessionDto);
  };

  router.post('/sign-up', limiter, async (req, res) => {
    const body = signUpRequestSchema.parse(req.body ?? {});
    await options.humanVerifier.verify(body.captchaToken, req.ip);
    sendSession(res, 201, await auth.signUp(body.email, body.password));
  });

  router.post('/sign-in', limiter, async (req, res) => {
    const body = signInRequestSchema.parse(req.body ?? {});
    sendSession(res, 200, await auth.signIn(body.email, body.password));
  });

  router.post('/sign-out', async (req, res) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (token) await auth.signOut(token);
    res.clearCookie(SESSION_COOKIE, cookie).status(204).end();
  });

  router.get('/session', async (req, res) => {
    const user = req.principal ? await auth.getUser(req.principal.userId) : null;
    res.set('Cache-Control', 'no-store').json({ user: user ? toUserDto(user) : null } satisfies SessionDto);
  });

  return router;
}
