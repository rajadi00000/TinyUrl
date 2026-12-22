import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../../web/dist', import.meta.url));

const bool = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((v) => v === 'true');

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const csv = z
  .string()
  .default('')
  .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  BASE_URL: z.url().optional(),
  WEB_DIST_DIR: z.string().min(1).default(DEFAULT_WEB_DIST),
  WEB_APP_URL: z.url().optional(),
  CORS_ORIGINS: csv.pipe(z.array(z.url())).transform((urls) => urls.map((u) => new URL(u).origin)),
  TRUST_PROXY: bool('false'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL')
    .optional(),
  DATABASE_POOL_MAX: positiveInt(10),
  // Used only without DATABASE_URL: embedded Postgres (PGlite). "memory://" = ephemeral.
  PGLITE_DATA_DIR: z.string().min(1).default('data/pglite'),
  MIGRATE_ON_START: bool('true'),
  REDIS_URL: z
    .string()
    .regex(/^rediss?:\/\//, 'must be a redis:// URL')
    .optional(),
  // Namespace for all keys, so environments can share a Redis.
  REDIS_KEY_PREFIX: z.string().max(64).default(''),

  METRICS_TOKEN: z.string().min(16).optional(),
  SENTRY_DSN: z.url().optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  CLEANUP_INTERVAL_MS: positiveInt(60 * 60_000),

  SESSION_TTL_DAYS: positiveInt(30),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  AUTH_RATE_LIMIT_WINDOW_MS: positiveInt(15 * 60_000),
  AUTH_RATE_LIMIT_MAX: positiveInt(20),

  LINK_CODE_LENGTH: z.coerce.number().int().min(4).max(16).default(7),
  LINK_RATE_LIMIT_WINDOW_MS: positiveInt(60_000),
  LINK_RATE_LIMIT_MAX: positiveInt(30),
  LINK_CACHE_TTL_SECONDS: positiveInt(300),
  // 0 writes every click immediately; otherwise clicks are buffered and flushed on this interval.
  LINK_CLICK_FLUSH_MS: z.coerce.number().int().min(0).default(5_000),
  LINK_BLOCKED_DOMAINS: csv.transform((domains) => domains.map((d) => d.toLowerCase())),
  SAFE_BROWSING_API_KEY: z.string().min(1).optional(),
  LINK_EXPIRED_RETENTION_DAYS: positiveInt(30),
});

export interface RateLimitConfig {
  windowMs: number;
  max: number;
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  baseUrl: string;
  webDistDir: string;
  webAppUrl: string | undefined;
  corsOrigins: string[];
  trustProxy: boolean;
  logLevel: string;
  database: {
    url: string | undefined;
    poolMax: number;
    pgliteDataDir: string;
    migrateOnStart: boolean;
  };
  redisUrl: string | undefined;
  redisKeyPrefix: string;
  metricsToken: string | undefined;
  sentryDsn: string | undefined;
  turnstileSecretKey: string | undefined;
  cleanupIntervalMs: number;
  auth: {
    sessionTtlDays: number;
    cookieSecure: boolean;
    rateLimit: RateLimitConfig;
  };
  links: {
    codeLength: number;
    rateLimit: RateLimitConfig;
    cacheTtlSeconds: number;
    clickFlushMs: number;
    blockedDomains: string[];
    safeBrowsingApiKey: string | undefined;
    expiredRetentionDays: number;
  };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  // Empty values (e.g. `BASE_URL=` copied from .env.example) mean "use the default".
  const defined = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(defined);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const env = parsed.data;
  const baseUrl = (env.BASE_URL ?? `http://localhost:${env.PORT}`).replace(/\/+$/, '');

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    baseUrl,
    webDistDir: env.WEB_DIST_DIR,
    webAppUrl: env.WEB_APP_URL?.replace(/\/+$/, ''),
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    logLevel: env.LOG_LEVEL,
    database: {
      url: env.DATABASE_URL,
      poolMax: env.DATABASE_POOL_MAX,
      pgliteDataDir: env.PGLITE_DATA_DIR,
      migrateOnStart: env.MIGRATE_ON_START,
    },
    redisUrl: env.REDIS_URL,
    redisKeyPrefix: env.REDIS_KEY_PREFIX,
    metricsToken: env.METRICS_TOKEN,
    sentryDsn: env.SENTRY_DSN,
    turnstileSecretKey: env.TURNSTILE_SECRET_KEY,
    cleanupIntervalMs: env.CLEANUP_INTERVAL_MS,
    auth: {
      sessionTtlDays: env.SESSION_TTL_DAYS,
      cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : baseUrl.startsWith('https://'),
      rateLimit: { windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS, max: env.AUTH_RATE_LIMIT_MAX },
    },
    links: {
      codeLength: env.LINK_CODE_LENGTH,
      rateLimit: { windowMs: env.LINK_RATE_LIMIT_WINDOW_MS, max: env.LINK_RATE_LIMIT_MAX },
      cacheTtlSeconds: env.LINK_CACHE_TTL_SECONDS,
      clickFlushMs: env.LINK_CLICK_FLUSH_MS,
      blockedDomains: env.LINK_BLOCKED_DOMAINS,
      safeBrowsingApiKey: env.SAFE_BROWSING_API_KEY,
      expiredRetentionDays: env.LINK_EXPIRED_RETENTION_DAYS,
    },
  };
}

/** Origins whose browser requests may change state (CSRF allow-list). */
export function trustedOrigins(config: AppConfig): string[] {
  const origins = new Set([new URL(config.baseUrl).origin, ...config.corsOrigins]);
  if (config.webAppUrl) origins.add(new URL(config.webAppUrl).origin);
  return [...origins];
}
