import type { ModuleFactory } from '../core/module.js';
import { createLinksModule } from './links/index.js';

/** Every feature module the server loads. Order matters only for root routers. */
export const moduleFactories: readonly ModuleFactory[] = [createLinksModule];
