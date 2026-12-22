import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { ApiErrorBody } from '@app/contracts';
import type { HealthCheck } from './core/health.js';
import { createReadinessHandler } from './core/health.js';
import { createErrorHandler } from './core/http/errorHandler.js';
import { createOriginCheck } from './core/http/originCheck.js';
import type { WebUi } from './core/http/webUi.js';
import type { AppModule } from './core/module.js';
import type { ErrorReporter } from './core/observability/errorReporter.js';
import { createHttpLogger } from './core/observability/httpLogger.js';
import type { Logger } from './core/observability/logger.js';
import { createMetricsHandler, type Metrics } from './core/observability/metrics.js';

export interface AppOptions {
  modules: readonly AppModule[];
  webUi: WebUi;
  logger: Logger;
  metrics: Metrics;
  metricsToken: string | undefined;
  readinessChecks: readonly HealthCheck[];
  errorReporter: ErrorReporter;
  corsOrigins: readonly string[];
  trustedOrigins: readonly string[];
  trustProxy: boolean;
  /** Allow the Cloudflare Turnstile widget in the served web app's CSP. */
  turnstile: boolean;
}

const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
const notFound = (message: string): ApiErrorBody => ({ error: { code: 'NOT_FOUND', message } });

export function createApp(options: AppOptions): Express {
  const { modules, webUi, logger, metrics } = options;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ? 1 : false);

  app.use(createHttpLogger(logger));
  app.use(metrics.httpMetrics);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          scriptSrc: ["'self'", ...(options.turnstile ? [TURNSTILE_ORIGIN] : [])],
          frameSrc: options.turnstile ? [TURNSTILE_ORIGIN] : ["'none'"],
        },
      },
    }),
  );

  // Before the body parser, so its errors (malformed/oversized JSON) still carry CORS headers.
  if (options.corsOrigins.length > 0) {
    app.use(
      '/api',
      cors({
        origin: [...options.corsOrigins],
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        allowedHeaders: ['Content-Type'],
        exposedHeaders: ['Location', 'RateLimit', 'RateLimit-Policy', 'X-Request-Id'],
        maxAge: 600,
      }),
    );
  }
  app.use('/api', createOriginCheck(options.trustedOrigins));

  app.use(express.json({ limit: '10kb' }));
  webUi.mountStatic(app);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/ready', createReadinessHandler(options.readinessChecks, logger));
  if (options.metricsToken) {
    app.get('/metrics', createMetricsHandler(metrics.registry, options.metricsToken));
  }

  for (const module of modules) {
    if (module.apiMiddleware) app.use('/api', ...module.apiMiddleware);
  }

  const api = Router();
  for (const module of modules) {
    if (module.api) api.use(`/${module.api.path}`, module.api.router);
  }
  app.use('/api/v1', api);
  app.use('/api', (_req, res) => {
    res.status(404).json(notFound('Unknown API endpoint.'));
  });

  for (const module of modules) {
    if (module.rootRouter) app.use(module.rootRouter);
  }

  app.use(webUi.fallback);
  app.use((_req, res) => {
    res.status(404).json(notFound('Not found.'));
  });
  app.use(createErrorHandler(webUi, options.errorReporter));

  return app;
}
