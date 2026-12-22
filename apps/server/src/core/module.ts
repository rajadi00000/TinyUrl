import type { RequestHandler, Router } from 'express';
import type { Registry } from 'prom-client';
import type { AppConfig } from '../config/env.js';
import type { Cache } from './cache/cache.js';
import type { Database } from './db/database.js';
import type { HealthCheck } from './health.js';
import type { RateLimiterFactory } from './http/rateLimit.js';
import type { Logger } from './observability/logger.js';
import type { HumanVerifier } from './security/humanVerifier.js';

/** Shared infrastructure handed to every feature module. */
export interface ModuleContext {
  config: AppConfig;
  db: Database;
  cache: Cache;
  logger: Logger;
  metrics: Registry;
  rateLimit: RateLimiterFactory;
  humanVerifier: HumanVerifier;
}

/** A running feature (links, auth, ...). */
export interface AppModule {
  /** Run on every /api request before any router (e.g. session lookup). */
  readonly apiMiddleware?: RequestHandler[];
  /** Mounted at /api/v1/<path>. */
  readonly api?: { path: string; router: Router };
  /** Mounted at the site root, after the API and before the web UI fallback. */
  readonly rootRouter?: Router;
  /** Contribute to GET /ready. */
  readonly healthChecks?: HealthCheck[];
  /** Start background work (timers, consumers). Not called in tests. */
  start?(): void;
  dispose?(): Promise<void> | void;
}

/** Static description of a module. Register it in src/modules/registry.ts. */
export interface ModuleDefinition {
  readonly name: string;
  /** Append-only SQL migrations (Postgres dialect), tracked per module. */
  readonly migrations: readonly string[];
  create(context: ModuleContext): AppModule;
}
