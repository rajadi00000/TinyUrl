# Handover: tiny/url

What has been built, why, how to run it, its current status, and what's next.
Last updated: 2026-12-24. Repo: `https://github.com/rajadi00000/TinyUrl` (branch `main`, working tree clean at commit `4b20f19`).

---

## 1. What this is

A URL shortener built as a **platform for web utilities**. More tools, accounts and admin features can be added as self-contained modules, without touching existing ones.

| Area | Technology |
| --- | --- |
| Monorepo | npm workspaces: `packages/contracts`, `apps/server`, `apps/web` |
| Backend | Node.js 24, TypeScript, Express 5 |
| Database | Postgres dialect only: `pg` in production, **PGlite** (embedded WASM Postgres) locally and in tests |
| Cache / rate limits | Redis (`ioredis`, `rate-limit-redis`), with in-memory fallbacks |
| Frontend | React 19, React Router 8, Vite 8, CSS Modules |
| Shared types | `@app/contracts`: zod request schemas and DTO types |
| Observability | pino + pino-http, prom-client, Sentry 11, OpenTelemetry 0.303 |
| Tests | Vitest 5, Supertest, Testing Library |
| CI/CD | GitHub Actions: `ci.yml` (pull requests), `deploy-pages.yml` (push to `main`) |

---

## 2. How the project evolved (session history)

1. **v1: a single Express app.** It had a layered architecture (domain / application / infrastructure / http), SQLite via `node:sqlite`, and a plain HTML/CSS/JS frontend in `public/`.
   - Design: "claim ticket" UI. The short link is shown as a perforated ticket stub; cobalt/fog palette; condensed display type; mono for codes.
   - Dependencies were upgraded to zod 4 and vitest 5 after `npm audit` flagged the older versions.
2. **Frontend framework question.** The user plans admin, accounts and more utilities, so the project moved to React + Vite.
3. **Platform restructure.**
   - Split into npm workspaces.
   - Server: a module system (`ModuleDefinition` and a registry).
   - Web: a feature system (`Feature` and a registry), with lazy-loaded routes.
   - Short codes share the root URL path with SPA routes, so app routes are kept in `RESERVED_CODES`.
4. **GitHub Pages deployment.** Pages is static only, so:
   - the web app deploys to Pages;
   - the API must run on a Node host;
   - added: `BASE_PATH`, `VITE_API_ORIGIN`, a `404.html` SPA fallback, server `CORS_ORIGINS` / `WEB_APP_URL`, and a post-deploy smoke test.
5. **Review fix.** CORS middleware moved **before** `express.json()`, so that body-parser errors (400 for malformed JSON, 413 for oversized bodies) still carry CORS headers. A regression test covers it.
6. **Production hardening.** Every row of the "what changes for production" table was implemented (section 4): Postgres, migrations, Redis, cache, batched clicks and analytics, abuse protection, accounts, observability, `/ready`, shared contracts, cleanup jobs.
7. **npm registry.** The machine's global npm config pointed at the corporate Artifactory, whose SSO session had expired, and GitHub runners can't reach it anyway. With the user's approval, a project `.npmrc` now pins `registry=https://registry.npmjs.org/` and the lockfile was regenerated.

---

## 3. Architecture

```
packages/contracts/        zod request schemas + DTO types (built to dist by root postinstall)
apps/server/src/
  core/                    Platform code; never imports a feature module
    module.ts                ModuleDefinition { name, migrations, create(ctx) } → AppModule
    db/                      Database interface, pg + PGlite adapters, runMigrations (advisory lock)
    cache/                   Cache interface: MemoryCache (LRU+TTL), RedisCache (fails soft)
    auth/principal.ts        req.principal, requireUser, requireRole
    security/                HumanVerifier: Cloudflare Turnstile (fails closed)
    http/                    errorHandler, rateLimit factory, originCheck (CSRF), webUi (SPA host)
    observability/           logger, httpLogger (request ids), metrics, errorReporter (Sentry)
    health.ts, scheduler.ts  /ready checks, non-overlapping interval jobs
  modules/registry.ts      [authModule, linksModule]  (auth first: it sets req.principal)
  modules/auth/            users, sessions, scrypt passwords, /api/v1/auth/*
  modules/links/           shortener, redirects, cache, click buffer, analytics, reports, moderation
  platform.ts              Composition root (db → migrations → redis → modules → app)
  instrumentation.ts       OpenTelemetry bootstrap, loaded via `node --import`
  scripts/                 migrate.ts, grant-admin.ts
apps/web/src/
  app/                     router (basename = BASE_URL), RootLayout (session-aware nav), RouteError
  features/registry.ts     [linksFeature, adminFeature, authFeature]
  features/links/          Shorten (ticket UI), My links (+30-day chart), Report a link
  features/auth/           Sign in / sign up (AuthForm), Account
  features/admin/          Report queue, link lookup, enable/disable
  shared/                  api client (credentials: include), SessionProvider, RequireSession, HumanCheck
```

**Rules that keep it extensible**
- Dependencies point inward: `http → application → domain`. Infrastructure implements `application/ports.ts`.
- Modules and features never import each other. They share only `ModuleContext` (db, cache, logger, metrics, rateLimit, humanVerifier) and `req.principal`.
- Migrations are append-only, use the Postgres dialect, and are tracked per module in `schema_migrations`.
- Domain errors carry a `kind`, which maps to an HTTP status: validation 400, unauthorized 401, forbidden 403, not_found 404, conflict 409, gone 410.
- **Every new top-level web route must be added to `RESERVED_CODES`** in `apps/server/src/modules/links/domain/code.ts`.

**Request pipeline (order matters)**
```
pino-http → metrics → helmet(CSP) → CORS(/api) → CSRF origin check(/api) → express.json(10kb)
→ static → /health /ready /metrics → module apiMiddleware (sessions) → /api/v1/<module>
→ /api 404 → module rootRouters (/:code) → SPA fallback → 404 → error handler
```

**Key flows**
- **Redirect** `GET /:code`:
  1. Check the cache (Redis or LRU); "not found" is cached for 30 seconds.
  2. On a miss, read the database and fill the cache.
  3. Disabled or expired links return 410.
  4. Record the click in a buffer, which is flushed every `LINK_CLICK_FLUSH_MS` into `links.clicks` and `link_clicks_daily`.
  5. Respond with a 302 (deliberately not a 301, so every click is counted).
- **Create** `POST /api/v1/links`:
  1. Rate limit.
  2. If anonymous, run the Turnstile check.
  3. Validate the URL: http/https only, no credentials, no self-links.
  4. Run safety checks: domain blocklist, then Safe Browsing (fails open).
  5. Insert the link, owned by the signed-in user if there is one.
  6. Delete any cached entry for the code.
- **Auth:**
  - Passwords: scrypt (N=2¹⁵) with a per-password salt.
  - Sessions: 256-bit tokens; only their SHA-256 hash is stored.
  - Cookie: `sid`, `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS.
  - Sign-in does dummy hashing work for unknown emails, so timing doesn't reveal which accounts exist.
- **Moderation:** anyone can report a link (CAPTCHA required if anonymous). An admin enable/disable resolves that link's open reports and clears its cache entry.

---

## 4. Production capabilities

| Concern | Implementation | Switch |
| --- | --- | --- |
| Database | `pg` Pool, or PGlite when there's no URL | `DATABASE_URL` |
| Migrations | Advisory lock, one transaction; on start or as a separate step | `MIGRATE_ON_START`, `npm run migrate` |
| Rate limits | express-rate-limit 8; Redis store when available; `passOnStoreError` | `REDIS_URL`, `*_RATE_LIMIT_*` |
| Redirect cache | `CacheRedirectCache` over the core `Cache` | `LINK_CACHE_TTL_SECONDS` |
| Click counting | `BufferedClickRecorder` (additive, multi-instance safe) or `DirectClickRecorder` (when set to 0) | `LINK_CLICK_FLUSH_MS` |
| Analytics | `link_clicks_daily`; 30-day series for the owner or an admin; no personal data | — |
| Abuse | Blocklist, Safe Browsing, Turnstile, reports, admin disable | `LINK_BLOCKED_DOMAINS`, `SAFE_BROWSING_API_KEY`, `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY` |
| Accounts | auth module, link ownership, admin role via CLI | `SESSION_TTL_DAYS`, `COOKIE_SECURE` |
| CSRF | Origin allow-list (`BASE_URL` origin, `CORS_ORIGINS`, `WEB_APP_URL`) | — |
| Observability | JSON logs + `X-Request-Id`; `/metrics` (bearer token); Sentry; OpenTelemetry | `LOG_LEVEL`, `METRICS_TOKEN`, `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT` |
| Health | `/health` (liveness), `/ready` (DB + Redis, 503 on failure) | — |
| Hygiene | Hourly purge of links expired more than N days ago, and of expired sessions | `LINK_EXPIRED_RETENTION_DAYS`, `CLEANUP_INTERVAL_MS` |

The full variable reference is `apps/server/.env.example`. Empty values fall back to the defaults.

---

## 5. Running it

**Local development (needs only Node 24):**
```bash
nvm use && npm install && npm run dev     # web http://localhost:5173, API http://localhost:3000
```
Data lives in `apps/server/data/pglite/`; delete it to reset. PGlite allows **one process at a time**: stop `npm run dev` before running `migrate` or `admin:grant` locally.

**Make an admin.** The user signs up first, then:
```bash
npm run build -w @app/server
npm run admin:grant -w @app/server -- you@example.com     # --revoke to undo
```
There's deliberately no API or UI path to admin; it needs database access. The change takes effect on the next request; reload the page to see the Admin nav item.

**Other commands:** `npm test`, `npm run typecheck`, `npm run build && npm start` (single-origin production mode), `npm run smoke` (with `WEB_URL` and `API_URL` set).

---

## 6. Deployment status and setup

**Hosting constraint (important).** Session cookies are `SameSite=Lax`, so the web app and API must be on the **same site** for sign-in to work. `*.github.io` plus an API on another domain is cross-site: links and redirects work, accounts don't. Options:
1. **Single origin (recommended):** one Node host runs `npm start` and serves web, API and redirects.
2. **Same site, two hosts:** e.g. `example.com` (Pages with a custom domain) and `go.example.com` (API).

**Not done yet: no API host has been chosen or deployed.** The Pages workflow exists but hasn't been run on GitHub.

GitHub repo setup:
- Settings → Pages → Source: **GitHub Actions**. This creates the `github-pages` environment; the VS Code warning "Value 'github-pages' is not valid" disappears once it exists.
- Variables: `API_ORIGIN`, and `TURNSTILE_SITE_KEY` if using Turnstile.
- Secrets: `SMOKE_EMAIL` and `SMOKE_PASSWORD` if Turnstile is on, so the smoke test can sign in and skip the CAPTCHA.

Minimum server environment:
```
NODE_ENV=production
BASE_URL=https://<short-domain>
DATABASE_URL=…
REDIS_URL=…
MIGRATE_ON_START=false
TRUST_PROXY=true
# split hosting only:
CORS_ORIGINS=…  WEB_APP_URL=…  WEB_DIST_DIR=/nonexistent
```
Build: `npm ci && npm run build`. Release step: `npm run migrate`. Start: `npm start`. Health checks: `/health` and `/ready`.

---

## 7. Verification status

| What | Status |
| --- | --- |
| Type check (all workspaces) | ✅ 0 errors |
| Server tests on PGlite | ✅ 58/58 |
| Server tests on real **PostgreSQL 16** (local throwaway instance, `TEST_DATABASE_URL`) | ✅ 58/58, including concurrent migrations under the advisory lock |
| Web tests | ✅ 18/18 |
| `npm audit` | ✅ 0 vulnerabilities |
| Production build + e2e: migrate step → `npm start` with OTel preloaded | ✅ Smoke test, accounts, batched clicks, analytics, CSRF, `/ready`, `/metrics` auth, request ids, admin CLI |
| Pages-style split deploy (base path `/TinyUrl/`, API on another origin, CORS) | ✅ Simulated locally with `vite preview` |
| **Redis code paths** (RedisCache, RedisStore) | ⚠️ Not run locally (no Redis; Docker daemon off). CI runs the server suite against Redis 7 on the first pull request. |
| Live Sentry, OTLP collector, Turnstile, Safe Browsing | ⚠️ Not exercised against real services; covered by unit tests with fake `fetch` |
| GitHub Actions workflows | ⚠️ Not yet run on GitHub |

Run the server tests against real services:
```bash
TEST_DATABASE_URL=postgres://… TEST_REDIS_URL=redis://… npm test -w @app/server
```
Each test platform gets its own Postgres schema and Redis key prefix.

---

## 8. Gotchas and environment notes

- **Newer library majors.** Check the actual APIs before changing code that uses them:
  - ioredis 6 (`import { Redis }`);
  - express-rate-limit 8 (`limit`, `passOnStoreError`);
  - rate-limit-redis 6 (`sendCommand(...args)`);
  - Sentry 11 (no `sendDefaultPii`; only sets up OpenTelemetry if `enableOpenTelemetrySetup` is set, so there's no conflict with our NodeSDK);
  - pino 10, pino-http 11 (named export `pinoHttp`);
  - PGlite 0.6 (`PGlite.create`, `exec` for multi-statement SQL);
  - OTel 0.303 (`NodeSDK({ serviceName, traceExporter, instrumentations })`);
  - React Router 8 (same core API as v7).
- **pg vs PGlite:** `BIGINT` comes back as a string from `pg`, so mappers use `Number()`. Migrations go through `exec` (multi-statement); queries use `query` (one statement, `$n` params).
- `instrumentation.ts` loads `.env` itself, because it runs before `index.ts`.
- `/metrics` is only mounted when `METRICS_TOKEN` is set.
- The contracts package must be built before typecheck, test or dev; the root `postinstall` and `npm run dev` handle this.
- The VS Code GitHub Actions extension warns about `vars.*`, `secrets.*` and `github-pages` until they exist in the repo. These warnings are harmless.
- On this machine, the global npm config points at a corporate Artifactory; the project `.npmrc` overrides it. Local Postgres is available via Homebrew (`initdb` + `pg_ctl`, used on port 55432); there's no local Redis.
- `.github/modernize/` belongs to a VS Code extension; leave it alone.

---

## 9. Future scope (suggested order)

**Before going public**
1. Choose a hosting model (single origin or custom domain) and deploy the API: Node 24 host, managed Postgres with backups/PITR, managed Redis.
2. Get the first CI run green (this validates the Redis paths). Enable Pages and set the repo variables and secrets.
3. Turn on Turnstile and Safe Browsing, set a blocklist, and grant the first admin.
4. Add a CSP `<meta>` tag for the Pages build (Pages can't set headers): `connect-src` set to the API origin, plus Turnstile hosts.
5. Write a privacy policy and terms (reserved routes already exist: `/privacy`, `/terms`).

**Accounts and moderation**
- Email verification and password reset. This needs an `EmailSender` port in core.
- Owners editing and deleting their links (delete must also clear the cache).
- Admin user management: list users, change roles, ban a user and disable their links.
- Periodic re-scan of existing links against Safe Browsing (scheduled job in the links module).
- Audit log for admin actions.
- An optional interstitial "preview" page for flagged-but-not-disabled links.

**Product**
- QR codes for links (client-side generation is enough).
- Custom domains per user (needs a domain table and host-based routing in the redirect router).
- Richer analytics: referrer domain and country, aggregated and anonymised; requires privacy review.
- API keys for programmatic use; `Authorization: Bearer` alongside cookies.
- More utilities as new modules and features (the registries make each one a folder plus one line).

**Scale and operations**
- Move the redirect path to the edge (e.g. Cloudflare Workers + KV) if latency or volume demands it; the cache abstraction already isolates lookups.
- Batch the `addClicks` SQL (`unnest` arrays) instead of one statement per code when traffic grows.
- Playwright e2e tests against a staging environment before promoting to production.
- Docker image and IaC for the API host; staging environment; automated database backups and restore drills.
- Alerting on `/ready` failures, 5xx rate, redirect latency (p95), and `link_redirects_total{outcome}`.
