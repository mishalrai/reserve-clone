# Development Guide

## Prerequisites

- Node.js 24 (`.nvmrc`)
- pnpm 12
- PostgreSQL 16 running locally

Docker and Redis are not needed for local development.

## First-time setup

```
pnpm install
createdb sawari_dev
createdb sawari_test
```

Environment file: **Pending** — `apps/api/.env.example` will list every variable once the
configuration module lands. `.env` files are git-ignored; never commit one.

```
pnpm db:migrate      # apply migrations to the database in DATABASE_URL
pnpm db:seed         # synthetic seed data
```

### pnpm build scripts

pnpm 12 does not run dependency install scripts unless they are allowed. The allow-list is
`allowBuilds` in `pnpm-workspace.yaml` (Prisma's client and engines are allowed there). If a
new dependency needs a build step, add it to that list deliberately rather than approving
everything.

## Running

```
pnpm dev:api         # NestJS API with watch
pnpm dev:web         # Next.js web app
```

Ports, the `/api` proxy and seeded sign-in accounts: **Pending**.

## Checks

```
pnpm lint
pnpm typecheck
pnpm test            # API unit tests
pnpm test:int        # API integration tests against sawari_test
pnpm e2e             # Playwright end-to-end tests
pnpm build
```

Run lint, type-check and the relevant tests after every meaningful change. Record runs in
TEST_REPORT.md.

## Database changes

Edit `apps/api/prisma/schema.prisma`, then create a migration with
`pnpm --filter @sawari/api db:migrate:dev`. Constraints Prisma cannot express (the
allocation exclusion constraint) are written by hand into the migration SQL. Details:
**Pending** until the first migration exists.

## Conventions

- Money is integer paisa. Times are UTC in storage; Asia/Kathmandu at the edges.
- Controllers validate and authorise; services hold logic and own transactions.
- Every route declares a permission or is explicitly public.
- No development driver (email capture, gateway simulator, local storage) may be enabled in
  production configuration.
- Tests use the real test database; do not mock Prisma.

## Reference site rules

- Never submit a booking, payment, cancellation, sign-up or profile change on the reference.
- Never call its API directly.
- Screenshots of it stay in git-ignored `.playwright-mcp/`.

## Project state

Read `CLAUDE.md`, then `docs/PROJECT_STATUS.md` and `docs/LIVE_PROGRESS.md`, before starting.
Update them, the backlog row and the test report when a milestone completes.

## Pending sections

Environment variables · seeded accounts · API documentation URL · end-to-end test setup ·
load-test usage · troubleshooting.
