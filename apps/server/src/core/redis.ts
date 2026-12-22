import { Redis } from 'ioredis';
import type { Logger } from './observability/logger.js';

export function createRedis(url: string, logger: Logger): Redis {
  const redis = new Redis(url, { maxRetriesPerRequest: 2 });
  let lastLogged = 0;
  redis.on('error', (err) => {
    // ioredis emits on every reconnect attempt; keep logs readable during outages.
    if (Date.now() - lastLogged > 30_000) {
      lastLogged = Date.now();
      logger.warn({ err }, 'redis connection error');
    }
  });
  return redis;
}
