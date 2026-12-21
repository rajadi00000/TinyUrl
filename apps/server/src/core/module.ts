import type { Router } from 'express';
import type { AppConfig } from '../config/env.js';
import type { Database } from './db/database.js';

/** Shared infrastructure handed to every feature module. */
export interface ModuleContext {
  config: AppConfig;
  db: Database;
}

/**
 * A self-contained feature (links, auth, admin, ...).
 * Register new modules in src/modules/registry.ts.
 */
export interface AppModule {
  readonly name: string;
  /** Mounted at /api/v1/<path>. */
  readonly api?: { path: string; router: Router };
  /** Mounted at the site root, after the API and before the web UI fallback. */
  readonly rootRouter?: Router;
  dispose?(): Promise<void> | void;
}

export type ModuleFactory = (context: ModuleContext) => AppModule;
