import type { Express } from 'express';
import { createApp } from './app.js';
import { trustedOrigins, type AppConfig } from './config/env.js';
import { MemoryCache, RedisCache } from './core/cache/cache.js';
import { openDatabase, type Database } from './core/db/database.js';
import { runMigrations } from './core/db/migrations.js';
import type { HealthCheck } from './core/health.js';
import { createRateLimiterFactory } from './core/http/rateLimit.js';
import { createWebUi } from './core/http/webUi.js';
import type { ModuleContext } from './core/module.js';
import { createErrorReporter } from './core/observability/errorReporter.js';
import { createLogger, type Logger } from './core/observability/logger.js';
import { createMetrics } from './core/observability/metrics.js';
import { createRedis } from './core/redis.js';
import { disabledHumanVerifier, TurnstileVerifier } from './core/security/humanVerifier.js';
import { moduleDefinitions } from './modules/registry.js';

export interface Platform {
  app: Express;
  logger: Logger;
  db: Database;
  /** Starts background work (click flushing, cleanup jobs). */
  start(): void;
  dispose(): Promise<void>;
}

export function createPlatformLogger(config: AppConfig): Logger {
  return createLogger({ level: config.logLevel, pretty: config.env === 'development' });
}

/** Composition root: opens shared infrastructure and wires every registered module. */
export async function createPlatform(config: AppConfig, logger = createPlatformLogger(config)): Promise<Platform> {
  const db = await openDatabase(config.database);
  if (!config.database.url && config.env === 'production') {
    logger.warn('DATABASE_URL is not set: using embedded PGlite, which supports a single instance only');
  }
  if (config.database.migrateOnStart) {
    const applied = await runMigrations(db, moduleDefinitions);
    if (applied.length > 0) logger.info({ applied }, 'database migrations applied');
  }

  const redis = config.redisUrl ? createRedis(config.redisUrl, logger) : undefined;
  const metrics = createMetrics();
  const errorReporter = await createErrorReporter(config.sentryDsn, config.env);
  const humanVerifier = config.turnstileSecretKey
    ? new TurnstileVerifier(config.turnstileSecretKey, logger)
    : disabledHumanVerifier;

  const context: ModuleContext = {
    config,
    db,
    cache: redis ? new RedisCache(redis, logger, `${config.redisKeyPrefix}cache:`) : new MemoryCache(),
    logger,
    metrics: metrics.registry,
    rateLimit: createRateLimiterFactory(redis, config.redisKeyPrefix),
    humanVerifier,
  };
  const modules = moduleDefinitions.map((definition) => definition.create(context));

  const readinessChecks: HealthCheck[] = [
    { name: 'database', check: async () => void (await db.query('SELECT 1')) },
    ...(redis ? [{ name: 'redis', check: async () => void (await redis.ping()) }] : []),
    ...modules.flatMap((module) => module.healthChecks ?? []),
  ];

  const app = createApp({
    modules,
    webUi: createWebUi(config.webDistDir, config.webAppUrl),
    logger,
    metrics,
    metricsToken: config.metricsToken,
    readinessChecks,
    errorReporter,
    corsOrigins: config.corsOrigins,
    trustedOrigins: trustedOrigins(config),
    trustProxy: config.trustProxy,
    turnstile: humanVerifier.enabled,
  });

  return {
    app,
    logger,
    db,
    start() {
      for (const module of modules) module.start?.();
    },
    async dispose() {
      for (const module of [...modules].reverse()) await module.dispose?.();
      await redis?.quit();
      await db.close();
      await errorReporter.flush();
    },
  };
}
