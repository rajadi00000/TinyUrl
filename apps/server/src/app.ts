import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { createErrorHandler, type ErrorBody } from './core/http/errorHandler.js';
import type { WebUi } from './core/http/webUi.js';
import type { AppModule } from './core/module.js';

export interface AppOptions {
  modules: readonly AppModule[];
  webUi: WebUi;
  corsOrigins?: readonly string[];
  trustProxy?: boolean;
}

const notFound = (message: string): ErrorBody => ({ error: { code: 'NOT_FOUND', message } });

export function createApp({ modules, webUi, corsOrigins = [], trustProxy = false }: AppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy ? 1 : false);

  app.use(helmet());

  // Before the body parser, so its errors (malformed/oversized JSON) still carry CORS headers.
  if (corsOrigins.length > 0) {
    app.use(
      '/api',
      cors({
        origin: [...corsOrigins],
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        allowedHeaders: ['Content-Type'],
        exposedHeaders: ['Location', 'RateLimit', 'RateLimit-Policy'],
        maxAge: 600,
      }),
    );
  }

  app.use(express.json({ limit: '10kb' }));
  webUi.mountStatic(app);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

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
  app.use(createErrorHandler(webUi));

  return app;
}
