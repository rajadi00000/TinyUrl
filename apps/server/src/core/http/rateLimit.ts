import type { ApiErrorBody } from '@app/contracts';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type { RateLimitConfig } from '../../config/env.js';

export interface RateLimiterOptions extends RateLimitConfig {
  /** Unique per limiter; namespaces its counters. */
  name: string;
  message: string;
}

export type RateLimiterFactory = (options: RateLimiterOptions) => RequestHandler;

/** Per-IP limiters; counters live in Redis when available so limits hold across instances. */
export function createRateLimiterFactory(redis: Redis | undefined, keyPrefix = ''): RateLimiterFactory {
  return ({ name, windowMs, max, message }) =>
    rateLimit({
      windowMs,
      limit: max,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      // A Redis outage must not take the API down with it.
      passOnStoreError: true,
      store: redis
        ? new RedisStore({
            prefix: `${keyPrefix}rl:${name}:`,
            sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
          })
        : undefined,
      message: { error: { code: 'RATE_LIMITED', message } } satisfies ApiErrorBody,
    });
}
