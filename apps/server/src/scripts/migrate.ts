// Applies pending migrations and exits. Run as a release step before starting new instances.
import { loadConfig } from '../config/env.js';
import { openDatabase } from '../core/db/database.js';
import { runMigrations } from '../core/db/migrations.js';
import { moduleDefinitions } from '../modules/registry.js';
import { createPlatformLogger } from '../platform.js';

try {
  process.loadEnvFile();
} catch {
  // .env is optional
}

const config = loadConfig();
const logger = createPlatformLogger(config);
const db = await openDatabase(config.database);
try {
  const applied = await runMigrations(db, moduleDefinitions);
  logger.info({ applied }, applied.length ? 'migrations applied' : 'database is up to date');
} finally {
  await db.close();
}
