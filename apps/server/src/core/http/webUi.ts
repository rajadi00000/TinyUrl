import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type Express, type RequestHandler, type Response } from 'express';

/**
 * Serves the built single-page app and its HTML shell. When the app is hosted elsewhere
 * (externalUrl, e.g. GitHub Pages), page requests are redirected there instead.
 */
export interface WebUi {
  mountStatic(app: Express): void;
  /** Sends the SPA shell with the given status; the client router renders the matching page. */
  sendPage(res: Response, status: number): void;
  fallback: RequestHandler;
}

export function createWebUi(distDir: string, externalUrl?: string): WebUi {
  const indexPath = join(distDir, 'index.html');
  const available = existsSync(indexPath);

  const sendPage = (res: Response, status: number) => {
    if (available) {
      res.status(status).set('Cache-Control', 'no-cache').sendFile(indexPath);
      return;
    }
    if (externalUrl) {
      // Unmatched SPA path, so the external app renders its "not found" page.
      res.set('Cache-Control', 'no-store').redirect(302, status === 200 ? `${externalUrl}/` : `${externalUrl}/not-found`);
      return;
    }
    res
      .status(status === 200 ? 404 : status)
      .type('text/plain')
      .send('Web UI is not built. Run "npm run build", or use the Vite dev server via "npm run dev".');
  };

  return {
    mountStatic(app) {
      if (!available) return;
      app.use('/assets', express.static(join(distDir, 'assets'), { immutable: true, maxAge: '1y' }));
      app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    },
    sendPage,
    fallback(req, res, next) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      sendPage(res, 200);
    },
  };
}
