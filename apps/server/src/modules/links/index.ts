import type { AppModule, ModuleContext } from '../../core/module.js';
import { ShortUrlService } from './application/ShortUrlService.js';
import { createLinksApiRouter } from './http/routes/apiRouter.js';
import { createRedirectRouter } from './http/routes/redirectRouter.js';
import { RandomCodeGenerator } from './infrastructure/codegen/RandomCodeGenerator.js';
import { SqliteShortUrlRepository } from './infrastructure/repositories/SqliteShortUrlRepository.js';

export function createLinksModule({ config, db }: ModuleContext): AppModule {
  const service = new ShortUrlService({
    repository: new SqliteShortUrlRepository(db),
    codeGenerator: new RandomCodeGenerator(config.links.codeLength),
    blockedHosts: [new URL(config.baseUrl).hostname.toLowerCase()],
  });

  return {
    name: 'links',
    api: {
      path: 'links',
      router: createLinksApiRouter({ service, baseUrl: config.baseUrl, rateLimit: config.links.rateLimit }),
    },
    rootRouter: createRedirectRouter(service),
  };
}
