import { loadConfig } from './config/env.js';
import { createPlatform } from './platform.js';

try {
  process.loadEnvFile();
} catch {
  // .env is optional
}

const config = loadConfig();
const platform = createPlatform(config);

const server = platform.app.listen(config.port, () => {
  console.log(`Server listening on ${config.baseUrl}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await platform.dispose();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
