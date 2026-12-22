# Deployment Status

Last updated: 2026-12-22

| Environment | Status | Notes |
|---|---|---|
| Local | Runnable | API, migrations and seed run against PostgreSQL 16 |
| Test (CI) | Workflow written, never run | Not pushed; three known reasons it would be red (see "Problems found") |
| Staging | **Not deployed — blocked** | No host, domain, credentials or approval |
| Production | Not authorised | Requires explicit owner approval |

**No container image has been built or run.** Docker's daemon was not available on the
development machine (`docker info`: "Cannot connect to the Docker daemon"). Everything about
the images and the running stack below is therefore *written and reviewed*, not *verified*.

## What was actually verified

All on one development machine (macOS arm64, Node 24.22, pnpm 12.3.4, PostgreSQL 16.16 via
Homebrew) on 2026-12-22. None of it on Linux, in a container, or on a staging host.

| Item | How | Result |
|---|---|---|
| Seed is idempotent | `pnpm --filter @sawari/api db:seed` twice against `sawari_dev` | Identical counts both runs: 10 cities, 27 child places, 36 routes, 180 route fares, 5 vehicle types, 3 suppliers, 26 vehicles, 8 drivers, 4 hourly plans (18 prices), 8 tour packages (29 prices), 5 hot deals, 1 promo code, 5 pages, 10 FAQs, 0 settings |
| Seed refuses production | `NODE_ENV=production` | Exits 1, nothing written |
| Seed admin and load users | Scratch database: `SEED_ADMIN_*`, `SEED_LOAD_USERS=25`; run twice | 1 SUPER_ADMIN and 25 customers created with Argon2id hashes (m=19456, t=2, p=1); second run changed nothing, a different admin password was ignored |
| Database init script | `infra/postgres/init/10-app-role.sh` against the local cluster with a scratch role | Role created without superuser/createdb; database owned by it |
| Migrations as a non-superuser | `prisma migrate deploy` as that role on an empty database | All 4 migrations applied; `btree_gist` created; 37 tables owned by the role |
| Restore drill | `infra/scripts/verify-restore.sh sawari_dev` | `RESTORE VERIFIED: 37 tables, 379 rows`; all row counts equal; migrations table identical; `VehicleAllocation_no_overlap` present with the same definition and rejects an overlap; 77 constraints, 101 indexes, 23 enum types; scratch database dropped |
| Backup failure and retention | `backup.sh` on a missing database; four aged dumps present | Exit 1 with `BACKUP FAILED`, no partial file; 2 old dumps pruned, newest 3 kept |
| Restore safety | `restore.sh` on scratch databases | Missing target without `--create`: refused (3). Non-empty target without `--force`: refused (3), data untouched. `--force`: replaced. Wrong checksum: failed (1). System database: refused |
| Production build recipe (same steps as `Dockerfile.api`, run outside Docker) | Frozen install, `prisma generate`, `nest build`, `pnpm deploy --prod`, generate into the bundle, `node dist/main.js` on port 4100 | Started; `/health/live` and `/health/ready` 200; catalogue endpoints served |
| Web run recipe (same steps as `Dockerfile.web`, outside Docker) | `pnpm deploy --prod`, `next start` on port 3100 from the bundle | Started and served pages with the security headers. **Only after ignoring type errors in a scratch copy** — the web app did not type-check at the time (in progress) |
| Compose file | `docker compose --env-file .env.staging.example -f docker-compose.staging.yml config` (the CLI works without the daemon) | Parses; required variables enforced; ConnectIPS overlay parses and demands the key path |
| Caddyfile | `caddy validate` and `caddy adapt` with Caddy 2.10.0 (official release binary, checksum checked), for acme+basic, internal+none and defaults | Valid; handler order is allow-list → docs 404 → basic auth (pages) → api / web |
| `.pfx` to PEM commands | Throwaway self-signed certificate | Key extracted, matches the certificate, usable by Node's RSA-SHA256 signer |
| API lint, type-check, unit tests | `pnpm --filter @sawari/api lint` / `typecheck`, `pnpm test` | Pass; 51 unit tests in 5 suites |
| API integration tests with `TEST_DATABASE_URL` | `pnpm test:int` against a private scratch database | 669 tests in 12 suites passed |
| Workflow files | YAML parse only | Parse |

### Load measurements

Local, single machine: the load generator, the API (one process, the production build, port
4100, `RATE_LIMIT_DISABLED=true`, `WORKER_ENABLED=false`) and PostgreSQL all shared one
laptop, over loopback, with the 26-vehicle seed catalogue and no TLS or proxy. These numbers
show the code path is sound; they say nothing about staging hardware or real network latency.

| Test | Requests | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
| Search, 20 concurrent users, 15 s | 56,343 | 3,756 /s | 5.3 ms | 7.6 ms | 9.0 ms | 0 |
| Search, 100 concurrent users, 15 s | 61,073 | 4,072 /s | 25.0 ms | 32.8 ms | 37.3 ms | 0 |
| Hold contention, 25 customers × 5 rounds | 125 | — | 58 ms | 147 ms | 177 ms | 0 unexpected |

Contention: every round had exactly one `201` and 24 `409 UNAVAILABLE`; no double booking; the
held vehicle disappeared from search for that slot.

## Written but not verified

| Item | Why not |
|---|---|
| `infra/Dockerfile.api`, `infra/Dockerfile.web` — building, image contents, non-root user, `HEALTHCHECK` | No Docker daemon. The command sequence was run by hand on macOS; the Linux image, corepack download, OpenSSL/Prisma engine match and file permissions were not |
| The compose stack running: start order, health checks, read-only root filesystems, dropped capabilities (especially postgres), tmpfs ownership, resource limits, networks | No Docker daemon |
| Caddy serving traffic: certificate issuance, allow-list and basic auth behaviour | Configuration validated; never run |
| `seed`, `backup`, `verify-restore` as compose jobs, and the restore commands in the guide | Scripts verified directly; the container wiring was not |
| `.github/workflows/ci.yml` | Never executed (nothing pushed) |
| `.github/workflows/deploy-staging.yml` | Skeleton; stops with an error by design |
| Playwright job | `e2e/package.json` does not exist |
| Backup scheduling and off-host copies | No host |
| ConnectIPS overlay | No credentials |

## Problems found

1. **`.gitignore` ignores a source directory.** The pattern `storage/` also matches
   `apps/api/src/storage/`, so `storage.service.ts` and `files.controller.ts` are not tracked.
   A clean checkout (CI, or a build on the staging host) fails to compile. Anchor the pattern
   (`/apps/api/storage/`).
2. **`pnpm audit --prod --audit-level high` fails**: two high advisories (`effect` ≤ 3.22.0,
   `deepmerge-ts` < 8.0.0), both reached through `@prisma/client → prisma → @prisma/config`,
   plus one moderate in `file-type` (< 21.3.1). The CI step is strict as specified, so CI is
   red until these are resolved (pnpm `overrides`, or a Prisma upgrade) or formally accepted.
3. **`apps/api` `start` script points at `dist/src/main.js`; the build writes `dist/main.js`.**
   The Dockerfile uses the real path. `pnpm --filter @sawari/api start` does not work.
4. **Web app does not currently pass lint or type-check** (`src/lib/api.ts:182`,
   `src/components/auth/auth-forms.tsx:109`), so `pnpm lint`, `pnpm typecheck` and the web
   build fail. In progress by its author.
5. **Only local-disk file storage exists.** `STORAGE_DRIVER=s3` passes configuration
   validation and then throws at start-up. Staging keeps uploads on a volume, which the
   database backup does not cover.
6. **No structured API logs.** `nestjs-pino` is installed but not wired in.

## Staging prerequisites

| Item | Status |
|---|---|
| Owner approval to deploy to staging | Not given |
| Staging host and domain | Not provided |
| TLS certificate | Automatic via the proxy once a domain exists; not exercised |
| Access restriction | Implemented in the proxy (allow-list + basic auth); ranges not provided |
| Staging database | Defined in compose; not created |
| ConnectIPS UAT credentials and `.pfx` | Not provided |
| SMTP / SMS credentials | Not provided |
| Object storage bucket | Not provided; S3 driver not implemented |
| Off-host backup location | Not provided |
| Container images built and run | **Not done** (Docker unavailable locally) |
| Backup and restore exercised | Done locally against `sawari_dev`; not on staging |
| CI run | Not done |

## History

No deployments.
