import type { RequestHandler } from 'express';
import type { AuthService } from '../application/AuthService.js';

export const SESSION_COOKIE = 'sid';

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return undefined;
}

/** Resolves the session cookie into req.principal for every API request. */
export function createSessionMiddleware(auth: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (token) req.principal = (await auth.authenticate(token)) ?? undefined;
    next();
  };
}
