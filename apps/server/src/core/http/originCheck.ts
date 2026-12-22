import type { RequestHandler } from 'express';
import { ForbiddenError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated APIs: browsers always send Origin on cross-site
 * state-changing requests, so reject any from origins we don't trust.
 */
export function createOriginCheck(trustedOrigins: readonly string[]): RequestHandler {
  const trusted = new Set(trustedOrigins);
  return (req, _res, next) => {
    const origin = req.get('origin');
    if (!SAFE_METHODS.has(req.method) && origin && !trusted.has(origin)) {
      throw new ForbiddenError('Cross-site request blocked.');
    }
    next();
  };
}
