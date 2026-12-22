import { Router } from 'express';
import type { Counter } from 'prom-client';
import { DomainError } from '../../../core/errors.js';
import type { ShortUrlService } from '../application/ShortUrlService.js';
import { isReservedCode, isWellFormedCode } from '../domain/code.js';

export function createRedirectRouter(links: ShortUrlService, redirects: Counter<'outcome'>): Router {
  const router = Router();

  router.get('/:code', async (req, res, next) => {
    const { code } = req.params;
    if (!isWellFormedCode(code) || isReservedCode(code)) return next();

    try {
      const target = await links.resolve(code);
      redirects.inc({ outcome: 'redirected' });
      // 302 (not 301) so browsers don't cache the hop and every click is counted.
      res.set('Cache-Control', 'no-store').redirect(302, target);
    } catch (err) {
      redirects.inc({ outcome: err instanceof DomainError ? err.code.toLowerCase() : 'error' });
      throw err;
    }
  });

  return router;
}
