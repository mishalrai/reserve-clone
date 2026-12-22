# Sawari

An independently built vehicle-booking website for Nepal (customer site + internal admin
dashboard), modelled on the observable behaviour of reservenepal.com. Staging only.

## Start of every session

1. Read this file.
2. Read `docs/PROJECT_STATUS.md`.
3. Read `docs/LIVE_PROGRESS.md`.
4. `git status`.
5. `git log --oneline -15` and look at recent changes.
6. Find incomplete tasks in `docs/IMPLEMENTATION_BACKLOG.md`.
7. Resume the highest-priority actionable task.

## End of every session or milestone

Update the backlog row (status, files, tests, result), `docs/LIVE_PROGRESS.md`,
`docs/PROJECT_STATUS.md`, `docs/TEST_REPORT.md`; record failures and blockers; commit with a
meaningful message; write down the next task.

## Hard rules

- Reference site: never submit a booking, payment, cancellation, sign-up or profile change;
  never call its API directly; only read what the rendered UI shows.
- Reference screenshots stay in git-ignored `.playwright-mcp/`. Do not copy its name, logo,
  copy, images or data.
- Staging only. No production deployment, production services, DNS changes, real payment
  credentials or real customer data without the owner's explicit approval.
- Never mark unverified work complete. Statuses: Not started, Investigating, Planned,
  In progress, Implemented, Testing, Verified, Blocked. Verified needs a recorded passing
  test run.
- Never report a test as passing without having run it.
- Never fake a successful payment or verification. Development drivers must not load in
  production.
- Money is integer paisa. Times are UTC in storage; business timezone is Asia/Kathmandu.
- No secrets in git.
- Scope changes need a TECHNICAL_DECISIONS.md entry and the owner's approval.

## Scope

In: customer site, booking backend, internal admin dashboard.
Out: merchant portal, driver app, native apps, shared rides, seat selection, reviews,
support tickets. Suppliers and drivers are admin-managed records without logins.
Roles: SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER, SUPPORT_AGENT, CUSTOMER.

## Layout

```
apps/api   NestJS API, Prisma schema and migrations, unit and integration tests
apps/web   Next.js web app (customer site and /admin)
e2e        Playwright tests
load       Load-test scripts
infra      Dockerfiles, compose, backup/restore
docs       Documentation and project state; docs/reference-analysis for reference findings
```

## Commands

```
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev:api          pnpm dev:web
pnpm lint             pnpm typecheck
pnpm test             # API unit tests
pnpm test:int         # API integration tests (PostgreSQL database sawari_test)
pnpm e2e              # Playwright
pnpm build
```

Local databases: `sawari_dev`, `sawari_test` (PostgreSQL 16). pnpm 12 runs dependency build
scripts only for packages listed under `allowBuilds` in `pnpm-workspace.yaml`.
