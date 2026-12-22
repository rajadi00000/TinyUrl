import type { ModuleDefinition } from '../../core/module.js';
import { every } from '../../core/scheduler.js';
import { AuthService } from './application/AuthService.js';
import { createAuthRouter } from './http/authRouter.js';
import { createSessionMiddleware } from './http/sessionMiddleware.js';
import { ScryptPasswordHasher } from './infrastructure/ScryptPasswordHasher.js';
import { SqlSessionRepository, SqlUserRepository } from './infrastructure/SqlRepositories.js';

const MIGRATIONS = [
  `CREATE TABLE users (
     id            UUID        PRIMARY KEY,
     email         TEXT        NOT NULL UNIQUE,
     role          TEXT        NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
     password_hash TEXT        NOT NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE sessions (
     token_hash TEXT        PRIMARY KEY,
     user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);`,
];

export const authModule: ModuleDefinition = {
  name: 'auth',
  migrations: MIGRATIONS,
  create({ config, db, logger, rateLimit, humanVerifier }) {
    const auth = new AuthService({
      users: new SqlUserRepository(db),
      sessions: new SqlSessionRepository(db),
      hasher: new ScryptPasswordHasher(),
      sessionTtlDays: config.auth.sessionTtlDays,
    });
    const stops: (() => void)[] = [];

    return {
      apiMiddleware: [createSessionMiddleware(auth)],
      api: {
        path: 'auth',
        router: createAuthRouter({
          auth,
          rateLimit,
          limits: config.auth.rateLimit,
          humanVerifier,
          cookieSecure: config.auth.cookieSecure,
        }),
      },
      start() {
        stops.push(every('auth.cleanup-sessions', config.cleanupIntervalMs, () => auth.cleanupExpiredSessions(), logger));
      },
      dispose() {
        for (const stop of stops) stop();
      },
    };
  },
};
