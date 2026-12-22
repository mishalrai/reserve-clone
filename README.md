# Sawari

A vehicle-booking website for Nepal: customer site, booking backend and internal admin
dashboard. Next.js, NestJS, Prisma, PostgreSQL, in a pnpm workspace.

**Status (2026-12-22):** built and passing its automated tests locally and in GitHub CI.
Not deployed anywhere, not release-ready, not approved for production. Payments run only
against a local simulator. See [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) before assuming
anything works outside a development machine.

## Layout

```
apps/api   NestJS API, Prisma schema and migrations, unit and integration tests
apps/web   Next.js web app: customer site and /admin dashboard
e2e        Playwright end-to-end tests
load       Load-test scripts
infra      Dockerfiles, compose, proxy config, backup and restore scripts (never run in a container)
docs       Documentation and project state
```

## Documentation

| Topic | File |
|---|---|
| Current state | [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md), [docs/LIVE_PROGRESS.md](docs/LIVE_PROGRESS.md) |
| Report for the owner | [docs/RELEASE_REPORT.md](docs/RELEASE_REPORT.md) |
| Release gates and blockers | [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) |
| Requirements and their status | [docs/IMPLEMENTATION_BACKLOG.md](docs/IMPLEMENTATION_BACKLOG.md) |
| Scope | [docs/PROJECT_SCOPE.md](docs/PROJECT_SCOPE.md) |
| Reference findings | [docs/reference-analysis/](docs/reference-analysis/) |
| Architecture and decisions | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md) |
| Database | [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) |
| API | [docs/API_SPECIFICATION.md](docs/API_SPECIFICATION.md) |
| Security | [docs/SECURITY_REPORT.md](docs/SECURITY_REPORT.md), [docs/SECURITY_FINDINGS.md](docs/SECURITY_FINDINGS.md), [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md), [docs/SECURITY_ARCHITECTURE.md](docs/SECURITY_ARCHITECTURE.md), [docs/SECURITY_THREAT_MODEL.md](docs/SECURITY_THREAT_MODEL.md) |
| Testing | [docs/TEST_REPORT.md](docs/TEST_REPORT.md), [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) |
| Development | [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md) |
| Deployment (staging only; never carried out) | [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md), [docs/DEPLOYMENT_STATUS.md](docs/DEPLOYMENT_STATUS.md) |

## Quick start

Requires Node 24, pnpm 12 and PostgreSQL 16. Full steps are in the
[development guide](docs/DEVELOPMENT_GUIDE.md).

```
pnpm install
createdb sawari_dev
cp apps/api/.env.example apps/api/.env    # set DATABASE_URL and the two secrets
pnpm db:migrate && pnpm db:seed
pnpm dev:api                              # http://localhost:4000/api/v1
pnpm dev:web                              # http://localhost:3000  (admin: /admin)
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:int`, `pnpm e2e`, `pnpm build`.
