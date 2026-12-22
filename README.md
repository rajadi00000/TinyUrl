# tiny/url

A web utilities platform. It ships with a link shortener, accounts and moderation, and it's built so new tools can be added as self-contained modules.

- **Backend:** Node.js, TypeScript, Express 5. Database is Postgres in production and PGlite (embedded Postgres) locally. Optional Redis. Logging with pino, metrics with Prometheus, error tracking with Sentry, tracing with OpenTelemetry.
- **Frontend:** React 19, React Router, Vite, CSS Modules.
- **Shared:** `@app/contracts`, zod request schemas and response types used by both apps.
- **Tests:** Vitest, Supertest, Testing Library. The suite runs on PGlite by default and on real Postgres + Redis in CI.

## Quick start

```bash
npm install        # also builds packages/contracts
npm run dev        # API on :3000, web app on http://localhost:5173
```

Local development needs no database or Redis server. The API uses embedded Postgres (PGlite) stored in `apps/server/data/pglite`.

| Script (repo root)                            | Purpose                                                   |
| --------------------------------------------- | --------------------------------------------------------- |
| `npm run dev`                                 | Contracts (watch) + server (tsx watch) + Vite             |
| `npm run build`                               | Build contracts → web → server                            |
| `npm start`                                   | Production server (OpenTelemetry preloaded)               |
| `npm run migrate`                             | Apply database migrations and exit (release step)         |
| `npm run admin:grant -w @app/server -- <email>` | Make a user an admin (`--revoke` to undo)              |
| `npm test` / `npm run typecheck`              | All workspaces                                            |
| `npm run smoke`                               | Post-deploy checks against live URLs (`WEB_URL`, `API_URL`) |

To run the server tests against real services, set `TEST_DATABASE_URL` and/or `TEST_REDIS_URL`. Each test gets its own Postgres schema and its own Redis key prefix.

## Layout

```
packages/contracts/          Request schemas (zod) + DTO types shared by server and web
apps/server/src/
├── core/                    Platform code; knows nothing about any feature
│   ├── module.ts              ModuleDefinition / AppModule / ModuleContext
│   ├── db/                    Database interface, pg + PGlite adapters, locked migrations
│   ├── cache/                 Cache interface, LRU + Redis implementations
│   ├── auth/principal.ts      req.principal, requireUser, requireRole
│   ├── security/              HumanVerifier (Cloudflare Turnstile)
│   ├── http/                  Error handler, rate limiting, CSRF origin check, SPA hosting
│   ├── observability/         Logger, request logs, metrics, error reporter
│   ├── health.ts              /ready checks
│   └── scheduler.ts           Background jobs
├── modules/
│   ├── registry.ts            ← enabled modules
│   ├── auth/                  Users, sessions, scrypt passwords
│   └── links/                 Shortener, redirects, analytics, reports, moderation
│       ├── domain/ application/ infrastructure/ http/
│       └── index.ts           Migrations + wiring
├── platform.ts                Composition root
├── instrumentation.ts         OpenTelemetry bootstrap (node --import)
└── scripts/                   migrate, grant-admin
apps/web/src/
├── app/                       Router, layout (session-aware nav)
├── features/
│   ├── registry.ts            ← enabled features
│   ├── links/                 Shorten, My links (+ daily chart), Report a link
│   ├── auth/                  Sign in, sign up, account
│   └── admin/                 Moderation queue, link lookup, enable/disable
└── shared/                    API client, session provider, human check, UI primitives
```

Dependencies point inward: `http → application → domain`, and `infrastructure` implements `application/ports.ts`. Modules never import each other. They share data through the `ModuleContext` (db, cache, logger, metrics, rate limiting, human verification) and through `req.principal`.

## How a request flows

```
pino-http (request id) → metrics → helmet (CSP) → CORS (/api, credentials) → CSRF origin check (/api)
→ JSON (10 KB) → static assets → /health, /ready, /metrics → session middleware (/api)
→ /api/v1/<module> → module root routers (/:code) → SPA fallback → error handler
```

**Redirect** (`GET /:code`):
1. Look up the code in the cache (Redis or LRU). On a miss, read Postgres and cache the result, including "not found" for 30 seconds.
2. Reject disabled or expired links.
3. Record the click in the in-memory buffer.
4. Respond with a 302.

The buffer is flushed every `LINK_CLICK_FLUSH_MS` into `links.clicks` and `link_clicks_daily`. Writes are additive, so running many instances is safe.

**Create** (`POST /api/v1/links`):
1. Rate limit (shared through Redis).
2. If the user isn't signed in, run the Turnstile check.
3. Check the URL is valid.
4. Run the safety checks (domain blocklist, then Google Safe Browsing).
5. Store the link, owned by the user if signed in.

## API

| Method | Path                           | Who        | Description                                  |
| ------ | ------------------------------ | ---------- | -------------------------------------------- |
| POST   | `/api/v1/auth/sign-up`         | anyone*    | Create account + session cookie              |
| POST   | `/api/v1/auth/sign-in`         | anyone     | Session cookie                               |
| POST   | `/api/v1/auth/sign-out`        | anyone     |                                              |
| GET    | `/api/v1/auth/session`         | anyone     | `{ user \| null }`                           |
| POST   | `/api/v1/links`                | anyone*    | Create a short link                          |
| GET    | `/api/v1/links?cursor&limit`   | signed in  | My links (keyset pagination)                 |
| GET    | `/api/v1/links/:code`          | anyone     | Link details + total clicks                  |
| GET    | `/api/v1/links/:code/clicks`   | owner/admin| 30 days of daily clicks                      |
| POST   | `/api/v1/links/:code/reports`  | anyone*    | Report abuse                                 |
| GET    | `/api/v1/links/reports`        | admin      | Open reports                                 |
| PATCH  | `/api/v1/links/:code/status`   | admin      | `active` / `disabled` (resolves its reports) |
| GET    | `/:code`                       | anyone     | 302 redirect (410 if disabled/expired)       |
| GET    | `/health` · `/ready` · `/metrics` | ops     | Liveness · dependency readiness · Prometheus (bearer token) |

\* When `TURNSTILE_SECRET_KEY` is set, anonymous callers must send a `captchaToken`.

Errors always have the shape `{ "error": { "code", "message" } }`. The status code follows the error kind: validation 400, unauthorized 401, forbidden 403, not found 404, conflict 409, gone 410, rate limited 429.

## Configuration

All server settings are listed and documented in [apps/server/.env.example](apps/server/.env.example). Empty values fall back to the defaults. The most important ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Managed Postgres. Unset = PGlite (single instance only). |
| `MIGRATE_ON_START` | `false` in production; run `npm run migrate` as a release step instead. |
| `REDIS_URL`, `REDIS_KEY_PREFIX` | Shared cache and rate limits. **Required for more than one instance.** |
| `TURNSTILE_SECRET_KEY` | Human check for anonymous create, sign-up and report. |
| `SAFE_BROWSING_API_KEY`, `LINK_BLOCKED_DOMAINS` | Link safety. |
| `METRICS_TOKEN`, `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT` | Observability. |
| `CORS_ORIGINS`, `WEB_APP_URL` | When the web app is hosted on another origin. |

Web build-time variables:

| Variable | Purpose |
| --- | --- |
| `VITE_API_ORIGIN` | API origin when the API is on a different host. |
| `VITE_TURNSTILE_SITE_KEY` | Public Turnstile key; shows the human check to anonymous users. |
| `BASE_PATH` | Sub-path the site is served from, e.g. `/TinyUrl/`. |

## Deploying

### Hosting model: decide this first

Sessions use `HttpOnly; SameSite=Lax` cookies. Browsers only send those to the API when the web app and API are on the **same site**. A GitHub Pages site (`*.github.io`) calling an API on another domain counts as cross-site, so **sign-in won't work there**. Anonymous shortening and redirects still work.

Pick one of these:

1. **Single origin (recommended).** Run `npm run build && npm start` on your Node host. The server serves the web app, the API and the redirects from one domain.
2. **Same site, two hosts.** For example `example.com` (web, Pages with a custom domain) and `go.example.com` (API). Set `CORS_ORIGINS` and `VITE_API_ORIGIN`.

### API host checklist

```
DATABASE_URL=postgres://…            # managed Postgres with automated backups / PITR
REDIS_URL=rediss://…                 # managed Redis
MIGRATE_ON_START=false               # run `npm run migrate` in the release phase
BASE_URL=https://<short-domain>
TRUST_PROXY=true
TURNSTILE_SECRET_KEY=…  SAFE_BROWSING_API_KEY=…
METRICS_TOKEN=…  SENTRY_DSN=…  OTEL_EXPORTER_OTLP_ENDPOINT=…
```

The commands are `npm ci && npm run build` to build, `npm run migrate` as the release step, and `npm start` to run. Point health checks at `/health` (liveness) and `/ready` (readiness). Then sign up and run `npm run admin:grant -w @app/server -- you@example.com`.

### GitHub Pages workflow

[deploy-pages.yml](.github/workflows/deploy-pages.yml) runs on every push to `main`:

1. Typecheck and test.
2. Build with these repository settings:
   - `BASE_PATH`;
   - `vars.API_ORIGIN` and `vars.TURNSTILE_SITE_KEY`.
3. Deploy.
4. Run [scripts/smoke-test.mjs](scripts/smoke-test.mjs) against the live site. It checks:
   - page and assets;
   - deep links;
   - `/health` and `/ready`;
   - CORS;
   - create → redirect → click counted.

When Turnstile is on, add `secrets.SMOKE_EMAIL` / `SMOKE_PASSWORD` for a dedicated account, so the smoke test can create links without a CAPTCHA.

Pull requests run [ci.yml](.github/workflows/ci.yml). It runs the full suite on PGlite, then runs the server suite again against **Postgres 17 + Redis 7** service containers.

## Adding a feature

**Server module:** create `modules/<name>/` with an `index.ts` that exports a `ModuleDefinition`:

```ts
export const notesModule: ModuleDefinition = {
  name: 'notes',
  migrations: ['CREATE TABLE notes (...)'],         // append-only, Postgres dialect
  create({ config, db, cache, logger, metrics, rateLimit, humanVerifier }) {
    return { api: { path: 'notes', router }, start() {}, dispose() {} };
  },
};
```

Then add it to [modules/registry.ts](apps/server/src/modules/registry.ts):
- Use `requireUser` / `requireRole('admin')` from `core/auth/principal.ts` for access control.
- Throw `DomainError` subclasses with a `kind`.
- Put request schemas and DTOs in `packages/contracts`.

**Web feature:** create `features/<name>/index.tsx` exporting `{ id, routes, nav }`. Nav items accept `visibleTo: 'everyone' | 'signed-in' | 'signed-out' | 'admin'`. Wrap protected routes in `<RequireSession role?>` and register the feature in [features/registry.ts](apps/web/src/features/registry.ts). **Add every new top-level route to `RESERVED_CODES`** in [code.ts](apps/server/src/modules/links/domain/code.ts).

## Security notes

- **Links:**
  - only `http`/`https`;
  - no embedded credentials;
  - no self-links;
  - domain blocklist plus Safe Browsing. Safe Browsing fails open if Google is unreachable; reports and admin disable are the backstop.
- **Short codes** are random (`crypto.randomInt`), so they can't be enumerated.
- **Passwords** use scrypt (N=2¹⁵) with a per-password salt and constant-time comparison. Sign-in also does dummy work when the email is unknown, so response time doesn't reveal which emails exist.
- **Sessions:**
  - 256-bit random tokens;
  - only their SHA-256 hashes are stored;
  - `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS;
  - expired sessions are purged hourly.
- **CSRF:** state-changing `/api` requests from origins that aren't trusted are rejected with 403.
- **Rate limits:** on create, report, sign-in and sign-up. Shared through Redis. If Redis fails, requests are let through rather than taking the API down.
- **Observability:** `/metrics` needs a bearer token. Cookie and authorization headers are redacted from logs. Metrics use route templates, never raw paths.
