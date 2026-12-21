import type { Express } from 'express';
import { createApp } from './app.js';
import type { AppConfig } from './config/env.js';
import { openDatabase } from './core/db/database.js';
import { createWebUi } from './core/http/webUi.js';
import { moduleFactories } from './modules/registry.js';

export interface Platform {
  app: Express;
  dispose(): Promise<void>;
}

/** Composition root: opens shared infrastructure and wires every registered module. */
export function createPlatform(config: AppConfig): Platform {
  const db = openDatabase(config.databasePath);
  const modules = moduleFactories.map((create) => create({ config, db }));
  const app = createApp({
    modules,
    webUi: createWebUi(config.webDistDir, config.webAppUrl),
    corsOrigins: config.corsOrigins,
    trustProxy: config.trustProxy,
  });

  return {
    app,
    async dispose() {
      for (const module of [...modules].reverse()) await module.dispose?.();
      db.close();
    },
  };
}
