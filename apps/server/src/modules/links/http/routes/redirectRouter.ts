import { Router } from 'express';
import type { ShortUrlService } from '../../application/ShortUrlService.js';
import { isReservedCode, isWellFormedCode } from '../../domain/code.js';

export function createRedirectRouter(service: ShortUrlService): Router {
  const router = Router();

  router.get('/:code', async (req, res, next) => {
    const { code } = req.params;
    if (!isWellFormedCode(code) || isReservedCode(code)) return next();

    const target = await service.resolve(code);
    // 302 (not 301) so browsers don't cache the hop and every click is counted.
    res.set('Cache-Control', 'no-store').redirect(302, target);
  });

  return router;
}
