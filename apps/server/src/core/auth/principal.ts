import type { UserRole } from '@app/contracts';
import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../errors.js';

/** The authenticated caller, set on `req.principal` by the auth module's middleware. */
export interface Principal {
  userId: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      principal?: Principal;
    }
  }
}

export const requireUser: RequestHandler = (req, _res, next) => {
  if (!req.principal) throw new UnauthorizedError();
  next();
};

export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    if (!req.principal) throw new UnauthorizedError();
    if (req.principal.role !== role) throw new ForbiddenError();
    next();
  };
}
