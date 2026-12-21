# tiny/url

A web utilities platform. It ships with a link shortener today and is structured so that more tools, user accounts and an admin area can be added as self-contained modules.

- **Backend:** Node.js, TypeScript, Express 5, SQLite (built into Node, so no native modules)
- **Frontend:** React 19, React Router, Vite, CSS Modules
- **Tests:** Vitest, Supertest, Testing Library

## Quick start

```bash
npm install
npm run dev        # API on :3000, web app on http://localhost:5173
```

| Script (from repo root) | Purpose                                                    |
| ----------------------- | ---------------------------------------------------------- |
| `npm run dev`           | Server (tsx watch) + Vite dev server, side by side         |
| `npm run build`         | Build web (`apps/web/dist`) then server (`apps/server/dist`) |
| `npm start`             | Run the production server; it also serves the built web app |
| `npm test`              | All test suites                                            |
| `npm run typecheck`     | Type-check every workspace                                 |
| `npm run smoke`         | Post-deploy checks against live URLs (`WEB_URL`, `API_URL`) |

Requires Node.js ≥ 22.13. In development, Vite proxies `/api` to the server. In production you can run it as a single Node process (API, redirects and web app together), or split it as described below.

## Deploying (GitHub Pages + API host)

GitHub Pages only serves static files, so it hosts the **web app**. The **API server** (Express, SQLite, `/:code` redirects) has to run on a host that can run Node, such as Render, Fly.io, Railway or Azure App Service. Short links use the API host's domain.

```
https://rajadi00000.github.io/TinyUrl/   ← web app (GitHub Pages)
        │  fetch /api/v1/* (CORS)
        ▼
https://<your-api-host>/                ← API + short-link redirects (Node)
```

### One-time setup

1. **Repo → Settings → Pages → Source:** select **GitHub Actions**.
2. **Deploy the API** anywhere that runs Node 24:
   - Build command: `npm ci && npm run build -w @app/server`
   - Start command: `npm start`
   - Set these environment variables:
     ```
     BASE_URL=https://<your-api-host>
     CORS_ORIGINS=https://rajadi00000.github.io
     WEB_APP_URL=https://rajadi00000.github.io/TinyUrl
     WEB_DIST_DIR=/nonexistent        # API-only: page requests redirect to WEB_APP_URL
     DATABASE_PATH=/data/app.db       # must be on a persistent disk
     TRUST_PROXY=true
     ```
3. **Repo → Settings → Secrets and variables → Actions → Variables:** add `API_ORIGIN` = `https://<your-api-host>`.

### What happens on every push to `main`

[deploy-pages.yml](.github/workflows/deploy-pages.yml) runs these jobs:

1. **build:** typecheck, run the tests, then build the web app with base path `/TinyUrl/`, the API origin from `vars.API_ORIGIN`, and a `404.html` copy so deep links work.
2. **deploy:** publish to GitHub Pages.
3. **smoke-test:** run [scripts/smoke-test.mjs](scripts/smoke-test.mjs) against the live site. It checks that:
   - the page and its assets load;
   - deep links fall back to the app;
   - the API is healthy and CORS allows the Pages origin;
   - a real link can be created, redirects correctly and counts the click.

   It retries to absorb CDN delay. The run fails if anything is broken. If `API_ORIGIN` isn't set, the API checks are skipped with a warning.

Pull requests run [ci.yml](.github/workflows/ci.yml): typecheck, test and build.

To check a deployment by hand:

```bash
WEB_URL=https://rajadi00000.github.io/TinyUrl/ API_URL=https://<your-api-host> npm run smoke
```

## Layout

```
apps/
├── server/                     @app/server
│   └── src/
│       ├── core/               Shared platform code: knows nothing about any feature
│       │   ├── module.ts         AppModule contract
│       │   ├── errors.ts         DomainError + ErrorKind (validation, not_found, conflict, …)
│       │   ├── db/database.ts    Shared SQLite connection + per-module migrations
│       │   └── http/             Error handler, SPA hosting
│       ├── modules/
│       │   ├── registry.ts       ← list of enabled modules
│       │   └── links/            Feature module (hexagonal inside)
│       │       ├── domain/         Pure rules: URL validation, codes, expiry
│       │       ├── application/    ShortUrlService + ports
│       │       ├── infrastructure/ SQLite repository, code generator
│       │       ├── http/           API router, redirect router, schemas
│       │       └── index.ts        createLinksModule()
│       ├── config/env.ts       Validated environment config
│       ├── app.ts              Express app assembly
│       ├── platform.ts         Composition root
│       └── index.ts            Process entry
└── web/                        @app/web
    └── src/
        ├── app/                Router, root layout, error boundary
        ├── features/
        │   ├── registry.ts       ← list of enabled features (routes + nav)
        │   └── links/            Shortener page, form, ticket, recent links, API client
        ├── shared/             API client, UI primitives, formatting
        ├── pages/              Site-level pages (404)
        └── styles/global.css   Design tokens + primitives
```

The same pattern applies on both sides. A feature lives in one folder and is switched on with a single line in a registry. Shared code (`core/`, `shared/`) never imports from a feature.

## API

| Method | Path                    | Description                      |
| ------ | ----------------------- | -------------------------------- |
| POST   | `/api/v1/links`         | Create a short link              |
| GET    | `/api/v1/links/:code`   | Link details and click count     |
| GET    | `/:code`                | 302 redirect to the original URL |
| GET    | `/health`               | Liveness check                   |

```bash
curl -X POST http://localhost:3000/api/v1/links \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com/very/long","alias":"promo","expiresInDays":7}'
```

Every error has the same shape, `{ "error": { "code", "message" } }`. Statuses come from the error's kind: validation 400, unauthorized 401, forbidden 403, not_found 404, conflict 409, gone 410, plus 429 when rate-limited.

## Routing

Request order on the server:

1. Static assets
2. `/health`
3. `/api/v1/*`
4. Module root routers (`/:code` redirects)
5. SPA fallback (`index.html`)

An unknown short code returns `index.html` with status 404, and the React app renders its "not found" page. Paths in `RESERVED_CODES` ([code.ts](apps/server/src/modules/links/domain/code.ts)) skip the redirect lookup and can't be used as custom endings. **Add any new top-level web route there.**

## Configuration

See [apps/server/.env.example](apps/server/.env.example). Empty values fall back to defaults.

| Variable                    | Default                  | Notes                                 |
| --------------------------- | ------------------------ | ------------------------------------- |
| `PORT`                      | `3000`                   |                                       |
| `BASE_URL`                  | `http://localhost:$PORT` | Public origin used in generated links |
| `DATABASE_PATH`             | `data/app.db`            | Shared by all modules; `:memory:` ok  |
| `WEB_DIST_DIR`              | `apps/web/dist`          |                                       |
| `WEB_APP_URL`               | —                        | External web app; page requests redirect there when no local build exists |
| `CORS_ORIGINS`              | —                        | Comma-separated origins allowed to call `/api` |
| `TRUST_PROXY`               | `false`                  | `true` behind a load balancer         |
| `LINK_CODE_LENGTH`          | `7`                      | 4–16                                  |
| `LINK_RATE_LIMIT_WINDOW_MS` | `60000`                  |                                       |
| `LINK_RATE_LIMIT_MAX`       | `30`                     | Link creations per window per IP      |

## Adding a feature

### Server module

1. Create `apps/server/src/modules/<name>/` with `domain/`, `application/`, `infrastructure/` and `http/`, following `links/`.
2. Export a factory: `create<Name>Module({ config, db }): AppModule`, returning `{ name, api?: { path, router }, rootRouter?, dispose? }`.
3. Call `migrate(db, '<name>', MIGRATIONS)` in the repository. Each module keeps its own append-only migration list.
4. Throw `DomainError` subclasses with a `kind`. The core maps them to HTTP responses.
5. Add the factory to [modules/registry.ts](apps/server/src/modules/registry.ts), and put any settings under a namespaced key in [config/env.ts](apps/server/src/config/env.ts).

### Web feature

1. Create `apps/web/src/features/<name>/`, with pages loaded through `React.lazy` so each feature gets its own bundle.
2. Export `{ id, routes, nav? }` and add it to [features/registry.ts](apps/web/src/features/registry.ts).
3. Call the API through `apiRequest` from [shared/api/client.ts](apps/web/src/shared/api/client.ts).
4. Add the route's top-level segment to `RESERVED_CODES` on the server.

### Planned features

| Feature  | Where it fits                                                                                                   |
| -------- | --------------------------------------------------------------------------------------------------------------- |
| Accounts | `modules/auth`: users and sessions tables, session-cookie middleware that sets `req.user`. Web: `features/auth` (`/login`, `/account`). |
| Admin    | `modules/admin`: routes guarded by a `requireRole('admin')` middleware (throws a `forbidden` error). Web: `features/admin` under `/admin/*`. |
| Link ownership | Add an `owner_id` migration to `links`, and pass `req.user?.id` into `ShortUrlService.shorten`.          |
| New utilities  | One server module (if it needs an API) and one web feature. Nav picks them up automatically.             |
| Postgres       | Implement each module's repository port against Postgres and swap it in that module's factory.           |

## Security

- Only `http`/`https` links can be shortened. Links with embedded credentials, and links to the site's own host, are rejected.
- Short codes are random (`crypto.randomInt`), so they can't be guessed or enumerated.
- `helmet` sets a strict CSP and other security headers. Request bodies are limited to 10 KB, and link creation is rate-limited per IP.
- React escapes all rendered values. Hashed assets are cached immutably, and `index.html` is served `no-cache`.
