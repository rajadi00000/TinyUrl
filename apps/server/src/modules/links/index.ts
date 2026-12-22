import { Counter } from 'prom-client';
import type { ModuleDefinition } from '../../core/module.js';
import { every } from '../../core/scheduler.js';
import { ModerationService } from './application/ModerationService.js';
import { ShortUrlService } from './application/ShortUrlService.js';
import { createLinksRouter } from './http/linksRouter.js';
import { createRedirectRouter } from './http/redirectRouter.js';
import { CacheRedirectCache } from './infrastructure/cache/CacheRedirectCache.js';
import { BufferedClickRecorder, DirectClickRecorder } from './infrastructure/clicks/ClickRecorders.js';
import { RandomCodeGenerator } from './infrastructure/codegen/RandomCodeGenerator.js';
import { SqlReportRepository, SqlShortUrlRepository } from './infrastructure/repositories/SqlRepositories.js';
import {
  CompositeSafetyChecker,
  DomainBlocklistChecker,
  GoogleSafeBrowsingChecker,
} from './infrastructure/safety/SafetyCheckers.js';

const MIGRATIONS = [
  // owner_id / reporter_id reference auth's users table without a foreign key, to keep modules independent.
  `CREATE TABLE links (
     code          TEXT        PRIMARY KEY,
     original_url  TEXT        NOT NULL,
     owner_id      UUID,
     status        TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
     status_reason TEXT,
     clicks        BIGINT      NOT NULL DEFAULT 0,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at    TIMESTAMPTZ
   );
   CREATE INDEX links_owner_created_idx ON links (owner_id, created_at DESC, code DESC) WHERE owner_id IS NOT NULL;
   CREATE INDEX links_expires_at_idx ON links (expires_at) WHERE expires_at IS NOT NULL;

   CREATE TABLE link_clicks_daily (
     code   TEXT   NOT NULL REFERENCES links (code) ON DELETE CASCADE,
     day    DATE   NOT NULL,
     clicks BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (code, day)
   );

   CREATE TABLE link_reports (
     id          UUID        PRIMARY KEY,
     code        TEXT        NOT NULL REFERENCES links (code) ON DELETE CASCADE,
     reason      TEXT        NOT NULL,
     details     TEXT,
     reporter_id UUID,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     resolved_at TIMESTAMPTZ
   );
   CREATE INDEX link_reports_open_idx ON link_reports (created_at DESC, id DESC) WHERE resolved_at IS NULL;`,
];

export const linksModule: ModuleDefinition = {
  name: 'links',
  migrations: MIGRATIONS,
  create({ config, db, cache, logger, metrics, rateLimit, humanVerifier }) {
    const repository = new SqlShortUrlRepository(db);
    const redirectCache = new CacheRedirectCache(cache, config.links.cacheTtlSeconds);
    const clickRecorder =
      config.links.clickFlushMs > 0
        ? new BufferedClickRecorder(repository, logger)
        : new DirectClickRecorder(repository, logger);

    const safetyChecker = new CompositeSafetyChecker([
      new DomainBlocklistChecker(config.links.blockedDomains),
      ...(config.links.safeBrowsingApiKey ? [new GoogleSafeBrowsingChecker(config.links.safeBrowsingApiKey, logger)] : []),
    ]);

    const links = new ShortUrlService({
      repository,
      codeGenerator: new RandomCodeGenerator(config.links.codeLength),
      safetyChecker,
      redirectCache,
      clickRecorder,
      blockedHosts: [new URL(config.baseUrl).hostname.toLowerCase()],
    });
    const moderation = new ModerationService({ repository, reports: new SqlReportRepository(db), redirectCache });

    const createdCounter = new Counter({
      name: 'links_created_total',
      help: 'Short links created',
      labelNames: ['owner'] as const,
      registers: [metrics],
    });
    const redirectCounter = new Counter({
      name: 'link_redirects_total',
      help: 'Short link resolutions by outcome',
      labelNames: ['outcome'] as const,
      registers: [metrics],
    });

    const stops: (() => void)[] = [];

    return {
      api: {
        path: 'links',
        router: createLinksRouter({
          links,
          moderation,
          baseUrl: config.baseUrl,
          rateLimit,
          limits: config.links.rateLimit,
          humanVerifier,
          createdCounter,
        }),
      },
      rootRouter: createRedirectRouter(links, redirectCounter),
      start() {
        if (config.links.clickFlushMs > 0) {
          stops.push(every('links.flush-clicks', config.links.clickFlushMs, () => clickRecorder.flush(), logger));
        }
        stops.push(
          every(
            'links.cleanup-expired',
            config.cleanupIntervalMs,
            async () => {
              const deleted = await links.cleanupExpired(config.links.expiredRetentionDays);
              if (deleted > 0) logger.info({ deleted }, 'deleted expired links');
            },
            logger,
          ),
        );
      },
      async dispose() {
        for (const stop of stops) stop();
        await clickRecorder.flush();
      },
    };
  },
};
