import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { ErrorBody } from '../../../../core/http/errorHandler.js';
import type { ShortUrlService } from '../../application/ShortUrlService.js';
import { isWellFormedCode } from '../../domain/code.js';
import { ShortUrlNotFoundError } from '../../domain/errors.js';
import { toShortUrlDto } from '../presenters.js';
import { createShortUrlSchema } from '../schemas.js';

export interface LinksApiRouterOptions {
  service: ShortUrlService;
  baseUrl: string;
  rateLimit: { windowMs: number; max: number };
}

export function createLinksApiRouter({ service, baseUrl, rateLimit: limits }: LinksApiRouterOptions): Router {
  const router = Router();

  const createLimiter = rateLimit({
    windowMs: limits.windowMs,
    limit: limits.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many links created. Wait a minute and try again.' },
    } satisfies ErrorBody,
  });

  router.post('/', createLimiter, async (req, res) => {
    const body = createShortUrlSchema.parse(req.body ?? {});
    const entry = await service.shorten(body);
    const dto = toShortUrlDto(entry, baseUrl);
    res.status(201).location(dto.shortUrl).json(dto);
  });

  router.get('/:code', async (req, res) => {
    const { code } = req.params;
    if (!isWellFormedCode(code)) throw new ShortUrlNotFoundError(code);
    const entry = await service.getStats(code);
    res.json(toShortUrlDto(entry, baseUrl));
  });

  return router;
}
