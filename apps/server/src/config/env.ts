import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../../web/dist', import.meta.url));

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  BASE_URL: z.url().optional(),
  DATABASE_PATH: z.string().min(1).default('data/app.db'),
  WEB_DIST_DIR: z.string().min(1).default(DEFAULT_WEB_DIST),
  // Where the web app is hosted when it isn't served by this process (e.g. GitHub Pages).
  WEB_APP_URL: z.url().optional(),
  // Comma-separated browser origins allowed to call the API cross-origin.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.url()))
    .transform((urls) => urls.map((u) => new URL(u).origin)),
  TRUST_PROXY: booleanString,

  LINK_CODE_LENGTH: z.coerce.number().int().min(4).max(16).default(7),
  LINK_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  LINK_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  baseUrl: string;
  databasePath: string;
  webDistDir: string;
  webAppUrl: string | undefined;
  corsOrigins: string[];
  trustProxy: boolean;
  links: {
    codeLength: number;
    rateLimit: { windowMs: number; max: number };
  };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  // Empty values (e.g. `BASE_URL=` copied from .env.example) mean "use the default".
  const defined = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(defined);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const env = parsed.data;
  return {
    env: env.NODE_ENV,
    port: env.PORT,
    baseUrl: (env.BASE_URL ?? `http://localhost:${env.PORT}`).replace(/\/+$/, ''),
    databasePath: env.DATABASE_PATH,
    webDistDir: env.WEB_DIST_DIR,
    webAppUrl: env.WEB_APP_URL?.replace(/\/+$/, ''),
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    links: {
      codeLength: env.LINK_CODE_LENGTH,
      rateLimit: { windowMs: env.LINK_RATE_LIMIT_WINDOW_MS, max: env.LINK_RATE_LIMIT_MAX },
    },
  };
}
