import type { ModuleDefinition } from '../core/module.js';
import { authModule } from './auth/index.js';
import { linksModule } from './links/index.js';

/** Every feature module the server loads. Auth first: its middleware sets req.principal for the others. */
export const moduleDefinitions: readonly ModuleDefinition[] = [authModule, linksModule];
