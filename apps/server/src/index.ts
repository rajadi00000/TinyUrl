import { loadConfig } from './config/env.js';
import { createPlatform } from './platform.js';

try {
  process.loadEnvFile();
} catch {
  // .env is optional
}

const config = loadConfig();
const platform = await createPlatform(config);
const { logger } = platform;

const server = platform.app.listen(config.port, () => {
  platform.start();
  logger.info({ baseUrl: config.baseUrl, env: config.env }, 'server listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');
  server.close(async () => {
    await platform.dispose();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
