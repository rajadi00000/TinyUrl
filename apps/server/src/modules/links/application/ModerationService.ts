import { randomUUID } from 'node:crypto';
import type { LinkStatus, ReportReason } from '@app/contracts';
import { ShortUrlNotFoundError } from '../domain/errors.js';
import type { LinkReport, ShortUrl } from '../domain/ShortUrl.js';
import type { RedirectCache, ReportCursor, ReportRepository, ShortUrlRepository } from './ports.js';

export interface ModerationServiceDeps {
  repository: ShortUrlRepository;
  reports: ReportRepository;
  redirectCache: RedirectCache;
  clock?: () => Date;
}

/** Abuse handling: user reports and admin enable/disable. */
export class ModerationService {
  private readonly clock: () => Date;

  constructor(private readonly deps: ModerationServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  async report(
    code: string,
    input: { reason: ReportReason; details?: string | undefined },
    reporterId: string | null,
  ): Promise<LinkReport> {
    if (!(await this.deps.repository.findByCode(code))) throw new ShortUrlNotFoundError(code);
    const report: LinkReport = {
      id: randomUUID(),
      code,
      reason: input.reason,
      details: input.details || null,
      reporterId,
      createdAt: this.clock(),
    };
    await this.deps.reports.create(report);
    return report;
  }

  listOpenReports(page: { limit: number; after?: ReportCursor }) {
    return this.deps.reports.listOpen(page);
  }

  /** Enabling or disabling a link counts as reviewing it, so its open reports are resolved. */
  async setStatus(code: string, status: LinkStatus, reason: string | null): Promise<ShortUrl> {
    if (!(await this.deps.repository.setStatus(code, status, reason))) throw new ShortUrlNotFoundError(code);
    await this.deps.reports.resolveForCode(code, this.clock());
    await this.deps.redirectCache.delete(code);
    return (await this.deps.repository.findByCode(code))!;
  }
}
