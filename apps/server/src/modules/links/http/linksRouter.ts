import {
  createLinkRequestSchema,
  pageQuerySchema,
  reportLinkRequestSchema,
  setLinkStatusRequestSchema,
  type DailyClicksDto,
  type LinkReportDto,
  type PageDto,
} from '@app/contracts';
import { Router, type Request } from 'express';
import type { Counter } from 'prom-client';
import { requireRole, requireUser } from '../../../core/auth/principal.js';
import type { RateLimiterFactory } from '../../../core/http/rateLimit.js';
import type { HumanVerifier } from '../../../core/security/humanVerifier.js';
import type { RateLimitConfig } from '../../../config/env.js';
import type { ModerationService } from '../application/ModerationService.js';
import type { ShortUrlService } from '../application/ShortUrlService.js';
import { isWellFormedCode } from '../domain/code.js';
import { ShortUrlNotFoundError } from '../domain/errors.js';
import { decodeCursor, encodeCursor, toLinkDto, toReportDto } from './presenters.js';

export interface LinksRouterOptions {
  links: ShortUrlService;
  moderation: ModerationService;
  baseUrl: string;
  rateLimit: RateLimiterFactory;
  limits: RateLimitConfig;
  humanVerifier: HumanVerifier;
  createdCounter: Counter<'owner'>;
}

function codeParam(req: Request): string {
  const code = String(req.params.code);
  if (!isWellFormedCode(code)) throw new ShortUrlNotFoundError(code);
  return code;
}

export function createLinksRouter(options: LinksRouterOptions): Router {
  const { links, moderation, baseUrl, humanVerifier } = options;
  const router = Router();

  const createLimiter = options.rateLimit({
    name: 'links-create',
    ...options.limits,
    message: 'Too many links created. Wait a minute and try again.',
  });
  const reportLimiter = options.rateLimit({
    name: 'links-report',
    ...options.limits,
    message: 'Too many reports. Wait a minute and try again.',
  });

  router.post('/', createLimiter, async (req, res) => {
    const { captchaToken, ...input } = createLinkRequestSchema.parse(req.body ?? {});
    // Signed-in users are already accountable; anonymous creation needs the human check.
    if (!req.principal) await humanVerifier.verify(captchaToken, req.ip);
    const entry = await links.shorten({ ...input, ownerId: req.principal?.userId ?? null });
    options.createdCounter.inc({ owner: req.principal ? 'user' : 'anonymous' });
    const dto = toLinkDto(entry, baseUrl);
    res.status(201).location(dto.shortUrl).json(dto);
  });

  router.get('/', requireUser, async (req, res) => {
    const { limit, cursor } = pageQuerySchema.parse(req.query);
    const after = decodeCursor(cursor);
    const items = await links.listOwned(req.principal!.userId, {
      limit,
      after: after && { createdAt: after.createdAt, code: after.id },
    });
    const last = items.at(-1);
    res.json({
      items: items.map((entry) => toLinkDto(entry, baseUrl)),
      nextCursor: items.length === limit && last ? encodeCursor(last.createdAt, last.code) : null,
    } satisfies PageDto<unknown>);
  });

  router.get('/reports', requireRole('admin'), async (req, res) => {
    const { limit, cursor } = pageQuerySchema.parse(req.query);
    const rows = await moderation.listOpenReports({ limit, after: decodeCursor(cursor) });
    const last = rows.at(-1)?.report;
    res.json({
      items: rows.map(({ report, link }) => toReportDto(report, link, baseUrl)),
      nextCursor: rows.length === limit && last ? encodeCursor(last.createdAt, last.id) : null,
    } satisfies PageDto<LinkReportDto>);
  });

  router.get('/:code', async (req, res) => {
    res.json(toLinkDto(await links.getLink(codeParam(req)), baseUrl));
  });

  router.get('/:code/clicks', requireUser, async (req, res) => {
    const code = codeParam(req);
    const days = await links.dailyClicks(code, req.principal!);
    res.json({ code, days: days.map(({ day, clicks }) => ({ date: day, clicks })) } satisfies DailyClicksDto);
  });

  router.post('/:code/reports', reportLimiter, async (req, res) => {
    const code = codeParam(req);
    const { captchaToken, ...report } = reportLinkRequestSchema.parse(req.body ?? {});
    if (!req.principal) await humanVerifier.verify(captchaToken, req.ip);
    await moderation.report(code, report, req.principal?.userId ?? null);
    res.status(202).json({ status: 'received' });
  });

  router.patch('/:code/status', requireRole('admin'), async (req, res) => {
    const body = setLinkStatusRequestSchema.parse(req.body ?? {});
    const entry = await moderation.setStatus(codeParam(req), body.status, body.reason ?? null);
    res.json(toLinkDto(entry, baseUrl));
  });

  return router;
}
