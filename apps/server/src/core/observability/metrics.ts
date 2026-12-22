import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export interface Metrics {
  /** Modules register their own counters/histograms here. */
  registry: Registry;
  httpMetrics: RequestHandler;
}

// Route templates only (never raw paths): short codes would explode label cardinality.
function routeLabel(req: Request): string {
  const path = (req.route as { path?: unknown } | undefined)?.path;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : 'unmatched';
}

export function createMetrics(): Metrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const duration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration by route template',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  return {
    registry,
    httpMetrics(req, res, next) {
      const end = duration.startTimer();
      res.on('finish', () => end({ method: req.method, route: routeLabel(req), status_code: res.statusCode }));
      next();
    },
  };
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Prometheus scrape endpoint, protected by a bearer token. */
export function createMetricsHandler(registry: Registry, token: string): RequestHandler {
  const expected = digest(`Bearer ${token}`);
  return async (req, res) => {
    if (!timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) {
      res.status(401).set('WWW-Authenticate', 'Bearer').end();
      return;
    }
    res.set('Content-Type', registry.contentType).send(await registry.metrics());
  };
}
