# Development Guide

Revised 2026-12-22 against commit `fe97c60`.

## Prerequisites

- Node.js 24 (`.nvmrc`; CI and the Dockerfiles use 24. `package.json` only requires 22 or newer)
- pnpm 12 (`packageManager` in `package.json`)
- PostgreSQL 16 running locally

Docker and Redis are not needed for local development.

## First-time setup

```
pnpm install
createdb sawari_dev      # development
createdb sawari_test     # API integration tests
createdb sawari_e2e      # end-to-end tests
cp apps/api/.env.example apps/api/.env
```

Edit `apps/api/.env`:

- `DATABASE_URL`: `postgresql://<your user>@localhost:5432/sawari_dev?schema=public`
- `JWT_ACCESS_SECRET` and `DATA_ENCRYPTION_KEY`: 32 or more characters each
  (`openssl rand -base64 48`). The API refuses to start without them.

Then:

```
pnpm db:migrate      # prisma migrate deploy against DATABASE_URL
pnpm db:seed         # synthetic catalogue; safe to run again
```

`.env` files are git-ignored; never commit one.

### How configuration is loaded

- **The API reads `apps/api/.env` by itself** when it starts from `apps/api`
  (`process.loadEnvFile('.env')` in `src/main.ts`). No `dotenv` wrapper or shell export is
  needed for `pnpm dev:api`. If there is no `.env`, the variables must already be in the
  environment, which is how containers and CI work.
- Prisma's command line (`db:migrate`) reads the same file. The seed creates a Prisma client,
  which also reads it; this was not re-checked for this update, so if the seed reports that
  `DATABASE_URL` is missing, export it in the shell.
- All variables are validated at start-up by `apps/api/src/config/env.ts`; a wrong value stops
  the API with a message naming the variable.
- The web app reads `apps/web/.env.local` (Next.js convention) if you create one from
  `apps/web/.env.example`. It runs without one.

### API variables

Every variable, with its default. The full rules are in `apps/api/src/config/env.ts` and
`apps/api/.env.example`.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test`, `staging`, `production` |
| `PORT` | `4000` | |
| `DATABASE_URL` | none (required) | |
| `WEB_ORIGIN` | `http://localhost:3000` | Used for emailed links, the Origin check on refresh and logout, and the simulator's return address |
| `JWT_ACCESS_SECRET`, `DATA_ENCRYPTION_KEY` | none (required) | 32+ characters |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | 60–3600 |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | 1–90 |
| `WORKER_ENABLED` | `true` | Background jobs inside the API |
| `RATE_LIMIT_DISABLED` | `false` | Refused in production |
| `LOG_LEVEL` | by environment | `debug` in development, `info` on staging and production, `silent` under test |
| `LOG_REQUEST_BODIES` | `false` | Adds redacted request bodies to request logs. Refused in production |
| `EMAIL_DRIVER` | `log` | `log` or `smtp` (`SMTP_URL` required). `log` refused in production |
| `EMAIL_FROM` | `Sawari <no-reply@example.test>` | |
| `SMS_DRIVER` | `log` | `log` or `http` (`SMS_HTTP_URL`, `SMS_HTTP_TOKEN` required; `SMS_SENDER` optional) |
| `STORAGE_DRIVER` | `local` | `local` or `s3` |
| `STORAGE_LOCAL_DIR` | `./storage` | Relative to `apps/api` |
| `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | none | Required with `STORAGE_DRIVER=s3` |
| `S3_ENDPOINT` | none | Empty for AWS; a URL for MinIO and similar |
| `S3_FORCE_PATH_STYLE` | follows `S3_ENDPOINT` | `true` / `false` |
| `S3_SERVER_SIDE_ENCRYPTION` | `AES256` | `AES256`, `aws:kms`, `none` |
| `S3_KMS_KEY_ID` | none | Only with `aws:kms` |
| `GOOGLE_CLIENT_ID` | none | Empty disables Google sign-in |
| `CONNECTIPS_ENABLED` | `false` | When `true`, the five `CONNECTIPS_*` values are required |
| `CONNECTIPS_BASE_URL` | `https://uat.connectips.com` | |
| `PAYMENT_SIMULATOR` | `false` | Set `true` locally to try online payment. Refused in production |

With the defaults, emails and texts are not sent: codes and links are in the
`NotificationDelivery` table (`body` column). To sign up locally, read the newest row for your
address.

### pnpm build scripts

pnpm 12 does not run dependency install scripts unless they are allowed. The allow-list is
`allowBuilds` in `pnpm-workspace.yaml`. If a new dependency needs a build step, add it there
deliberately. The same file holds two security overrides for Prisma's tooling; see
TECHNICAL_DECISIONS.md TD-17 before touching them.

## Running the three applications

There are two processes. The customer website and the admin dashboard are the same Next.js app.

| What | Command | Address |
|---|---|---|
| API | `pnpm dev:api` | `http://localhost:4000/api/v1` |
| Customer website | `pnpm dev:web` | `http://localhost:3000` |
| Admin dashboard | same process as the website | `http://localhost:3000/admin` |

- The browser talks only to port 3000. The web app forwards `/api/v1/*` to the API at
  `API_ORIGIN` (default `http://localhost:4000`). Nothing else under `/api` is forwarded.
- **API documentation** (Swagger) is at `http://localhost:4000/api/docs`, directly on the API
  port and only when `NODE_ENV=development`. It is not reachable through port 3000.
- **Online payment locally**: set `PAYMENT_SIMULATOR=true` in `apps/api/.env`. Checkout then
  posts to a test page served by the API that offers "approve" and "decline".
- **A first staff account**: run the seed once with `SEED_ADMIN_EMAIL` and
  `SEED_ADMIN_PASSWORD` (12+ characters) set. Sign in at `/admin/sign-in`; you will be asked
  to enrol an authenticator app. Further staff are invited from Admin → Users; with the log
  email driver the invitation link is in `NotificationDelivery`.
- **Health**: `GET /api/v1/health/live` and `/api/v1/health/ready`.
- Local databases `sawari_dev` and `sawari_demo` hold test accounts and leftovers. Never seed
  staging from them.

### Running a second copy of the web app

`next dev` and `next build` write to `.next` by default, so two copies started from
`apps/web` would overwrite each other's output. Set `NEXT_DIST_DIR` to give one of them its own
directory (the end-to-end suite uses `.next-e2e`):

```
NEXT_DIST_DIR=.next-demo API_ORIGIN=http://localhost:4100 pnpm --filter @sawari/web exec next dev -p 3100
```

`.next-*/` is git-ignored.

## Checks

```
pnpm lint
pnpm typecheck
pnpm test            # API unit tests (no database), under a second
pnpm test:int        # API integration tests against sawari_test (or TEST_DATABASE_URL)
pnpm e2e             # Playwright end-to-end tests
pnpm build
```

- The integration suite applies migrations itself, runs in one process (`--runInBand`), and
  uses its own environment (`apps/api/test/env.ts`): log drivers, simulator on, rate limiting
  off, uploads in `apps/api/storage-test`.
- Run lint, type-check and the relevant tests after every meaningful change, and record runs
  in TEST_REPORT.md.

## End-to-end tests

The suite starts its own API and web app, isolated from your development ones:

| | Development stack | End-to-end stack |
|---|---|---|
| API port | 4000 | 4200 (`E2E_API_PORT`) |
| Web port | 3000 | 3200 (`E2E_WEB_PORT`) |
| Database | `sawari_dev` | `sawari_e2e` (`E2E_DATABASE_URL`) |
| Uploads | `apps/api/storage` | `apps/api/storage-e2e` |
| Next.js build directory | `.next` | `.next-e2e` |

Before each run it migrates `sawari_e2e`, clears what earlier runs booked, and seeds. It sets
its own test-only secrets, the log drivers, the simulator and `RATE_LIMIT_DISABLED=true`
(`e2e/support/env.ts`); none of that touches `apps/api/.env`.

```
pnpm --filter @sawari/e2e exec playwright install chromium firefox webkit   # once
pnpm e2e                                         # everything, web app in development mode
pnpm --filter @sawari/e2e test:chromium          # the Chromium project only
E2E_WEB_MODE=prod pnpm e2e                       # build the web app and test the production build
pnpm --filter @sawari/e2e exec playwright test tests/journey.spec.ts --project=chromium
pnpm --filter @sawari/e2e test:report            # open the last HTML report
```

- `E2E_WEB_MODE`: `dev` (default) runs `next dev`; `prod` runs `next build` and `next start`.
  Four security checks run only in `prod` mode (strict CSP, HSTS, API documentation
  unreachable), so run that mode before relying on them. In `prod` mode the WebKit journey is
  skipped: WebKit will not load a production build over plain http.
- `E2E_WORKERS` sets the number of workers (default 4 locally, 2 in CI).
- Outside CI, a stack already listening on ports 4200 and 3200 is reused instead of started.
  If a run seems to test stale code, stop whatever is on those ports.
- Projects: `chromium` (everything except the responsive files), `firefox` and `webkit` (the
  two journey files only), and `mobile-390`, `tablet-768`, `desktop-1280` (the responsive and
  accessibility-at-width files, in Chromium).
- Firefox does not launch on the current development machine. It runs in GitHub CI.
- Reports, traces and screenshots go to `e2e/playwright-report`, `e2e/test-results` and
  `e2e/screenshots`, all git-ignored.

## Load scripts

`load/search.mjs` and `load/hold-contention.mjs` are plain Node scripts with no dependencies;
usage is at the top of each file. They need an API started with `RATE_LIMIT_DISABLED=true`,
so use a throwaway instance. The contention script needs customers created by the seed with
`SEED_LOAD_USERS` and `SEED_LOAD_PASSWORD`. There is no `pnpm load` script.

## Database changes

Edit `apps/api/prisma/schema.prisma`, then create a migration with
`pnpm --filter @sawari/api db:migrate:dev`. Anything Prisma cannot express is written by hand
into the migration SQL: the allocation exclusion constraint, check constraints, the lower-case
indexes and the audit-log trigger are all there already (DATABASE_SCHEMA.md). Never use
`prisma db push`: it would not create them. Update DATABASE_SCHEMA.md with the change.

In raw SQL, compare timestamps with `timezone('UTC', now())`, never bare `now()`
(`apps/api/src/common/time.ts`).

## Conventions

- Money is integer paisa. Times are UTC in storage; Asia/Kathmandu at the edges.
- Controllers validate and authorise; services hold logic and own transactions.
- Every route declares `@Public()`, `@Authenticated()` or `@Permissions(...)`. A route with
  none is refused, and the permission-matrix tests fail if a new admin route is not listed in
  them.
- Nothing called while a database lock is held may use a second connection: pass the
  transaction client down (TD-21).
- For update bodies, use `Given()` and `Clearable()` as in `admin/fleet.controller.ts` rather
  than `@IsOptional()`, which also lets `null` through.
- The payment simulator and the log email and SMS drivers cannot be enabled when
  `NODE_ENV=production`; the configuration refuses to start.
- Tests use the real test database; do not mock Prisma.
- When an API route changes, update API_SPECIFICATION.md.

## Reference site rules

- Never submit a booking, payment, cancellation, sign-up or profile change on the reference.
- Never call its API directly.
- Screenshots of it stay in git-ignored `.playwright-mcp/`.

## Project state

Read `CLAUDE.md`, then `docs/PROJECT_STATUS.md` and `docs/LIVE_PROGRESS.md`, before starting.
Update them, the backlog row and the test report when a milestone completes.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| API exits with "Invalid configuration" | A variable in `apps/api/.env` breaks a rule; the message names it |
| 429 on sign-in while testing by hand | 10 sign-in requests a minute per address; wait, or set `RATE_LIMIT_DISABLED=true` locally |
| No verification email | The log driver sends nothing; read `NotificationDelivery` |
| "Online payment is not available" at checkout | Neither `PAYMENT_SIMULATOR` nor `CONNECTIPS_ENABLED` is on |
| 503 `BUSY` under heavy local load | The database could not start or finish a transaction in time; retry |
| Playwright cannot connect to the database | `sawari_e2e` does not exist, or `E2E_DATABASE_URL` is wrong |
