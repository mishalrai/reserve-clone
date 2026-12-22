# Deployment Status

Last updated: 2026-12-22, for commit `fe97c60`.

**Nothing is deployed. No container image has ever been built or run.** There is no staging
environment and no production environment. The application has only ever run on a development
machine and inside GitHub's CI runners.

| Environment | Status | Notes |
|---|---|---|
| Local | Runs | API, web app, migrations and seed run against PostgreSQL 16 without containers |
| CI (GitHub Actions) | Runs, green at `fe97c60` | Run 51028902223: lint, types, unit, integration, audit, both builds, Playwright. The applications are started directly on the runner, not from the Docker images |
| Staging | **Not deployed — blocked** | No host, domain, credentials or approval. No image built |
| Production | **Not authorised** | Requires the owner's explicit approval; no workflow exists for it |

Docker's daemon was not available on the development machine (`docker info`: "Cannot connect
to the Docker daemon"). Everything about the images and the running stack is therefore
*written and reviewed*, not *verified*. The CI workflow does not build the images either.

## What was actually verified

### On GitHub, at `fe97c60` (run 51028902223)

| Item | Result |
|---|---|
| Frozen-lockfile install, Prisma client generation | Passed |
| Lint and type-check, all packages | Passed |
| API unit tests | 75 passed |
| API integration tests against a PostgreSQL 16 service container (all eight migrations applied by the suite) | 726 passed |
| `pnpm audit --prod --audit-level high` | Passed; one moderate advisory reported (SF-40) |
| `nest build` of the API and `next build` of the web app | Passed |
| Playwright suite: API and web started on the runner in development mode, dedicated database, migrations and seed applied by the suite | 175 passed, 0 failed, 28 skipped |

This shows that a clean checkout installs, builds, migrates, seeds and runs on Linux. It does
not exercise any file under `infra/`.

### On one development machine, by hand

macOS arm64, Node 24, pnpm 12, PostgreSQL 16 via Homebrew. The rows marked "early" were checked
when the project had four migrations and 37 tables counting Prisma's own; they have not been
repeated since and their counts are as recorded then.

| Item | How | Result | When |
|---|---|---|---|
| Seed is idempotent | `db:seed` twice against `sawari_dev` | Identical counts both runs: 10 cities, 27 child places, 36 routes, 180 route fares, 5 vehicle types, 3 suppliers, 26 vehicles, 8 drivers, 4 hourly plans (18 prices), 8 tour packages (29 prices), 5 hot deals, 1 promo code, 5 pages, 10 FAQs, 0 settings | early |
| Seed refuses production | `NODE_ENV=production` | Exits 1, nothing written | early |
| Seed admin and load users | Scratch database: `SEED_ADMIN_*`, `SEED_LOAD_USERS=25`; run twice | 1 SUPER_ADMIN and 25 customers created; second run changed nothing | early |
| Database init script | `infra/postgres/init/10-app-role.sh` against the local cluster with a scratch role | Role created without superuser or createdb; database owned by it | early |
| Migrations as a non-superuser | `prisma migrate deploy` as that role on an empty database | The four migrations of the time applied; `btree_gist` created. **Not repeated for migrations 5 to 8**, one of which creates a function and a trigger | early |
| Restore drill | `infra/scripts/verify-restore.sh sawari_dev` | Passed: row counts equal, migrations table identical, exclusion constraint present and rejecting an overlap, scratch database dropped. Re-run after the drill was changed to restore as a non-superuser role (SF-35): all checks passed, including "restored database is owned by the non-superuser drill role" | early; re-run after SF-35 |
| Backup failure and retention | `backup.sh` on a missing database; four aged dumps present | Exit 1 with `BACKUP FAILED`, no partial file; old dumps pruned, newest kept | early |
| Restore safety | `restore.sh` on scratch databases | Refuses a missing target without `--create`, a non-empty target without `--force`, a wrong checksum and a system database | early |
| Production build recipe of the API (the steps in `Dockerfile.api`, run outside Docker) | Frozen install, generate, build, `pnpm deploy --prod`, `node dist/main.js` | Started; health endpoints 200 | early |
| Web run recipe (the steps in `Dockerfile.web`, outside Docker) | `pnpm deploy --prod`, `next start` | Started and served pages with the security headers. At the time this needed type errors ignored in a scratch copy; the web app now type-checks and builds in CI, but this recipe has not been re-run | early |
| Compose file | `docker compose … config` (works without the daemon) | Parses; required variables enforced; ConnectIPS overlay parses. Not re-checked since the S3 and logging variables were added | early |
| Caddyfile | `caddy validate` and `caddy adapt` with Caddy 2.10.0 | Valid; handler order is allow-list → docs 404 → basic auth (pages) → api / web | early |
| `.pfx` to PEM commands | Throwaway self-signed certificate | Key extracted, matches the certificate, usable by Node's RSA-SHA256 signer | early |
| End-to-end suite against a production build of the web app | `E2E_WEB_MODE=prod`, Chromium and three viewports | 175 passed, 0 failed, 24 skipped | at `fe97c60` (LIVE_PROGRESS.md) |
| Integration suite with a two-connection pool | `connection_limit=2` | Passed (SF-49) | at `1a68b9c` or later (LIVE_PROGRESS.md) |

### Load measurements

One informal measurement on one laptop over loopback; see TEST_REPORT.md for the table and its
caveats (search p95 7.6 ms at 20 users and 32.8 ms at 100; 25 customers × 5 rounds racing for
one vehicle gave exactly one success per round). It says nothing about staging hardware. No
performance targets have been set.

## Written but not verified

| Item | Why not |
|---|---|
| `infra/Dockerfile.api`, `infra/Dockerfile.web`: building, image contents, non-root user, `HEALTHCHECK` | No Docker daemon. The Linux image, corepack download, OpenSSL and Prisma engine match, and file permissions are untested |
| The compose stack running: start order, health checks, read-only root filesystems, dropped capabilities (especially postgres), tmpfs ownership, resource limits, networks | No Docker daemon |
| Caddy serving traffic: certificate issuance, allow-list, basic auth, the `/api/docs*` block | Configuration validated; never run |
| `seed`, `backup`, `verify-restore` as compose jobs, and the restore commands in the guide | Scripts verified directly; the container wiring was not |
| S3 storage driver against a bucket | No bucket or keys; unit tests mock the SDK |
| Structured logs collected from a container | Logging is tested in the integration suite; never observed from a running container |
| `.github/workflows/deploy-staging.yml` | Skeleton; checks its inputs and then stops with an error by design. The GitHub "staging" environment does not exist |
| Backup scheduling and off-host copies | No host |
| ConnectIPS overlay | No credentials |
| SMTP and SMS delivery, Google sign-in | No credentials |

## Problems recorded earlier and their state now

| Problem (as first recorded) | State at `fe97c60` |
|---|---|
| `.gitignore` pattern `storage/` hid `apps/api/src/storage/`; a clean checkout did not compile | Fixed in `0bf712a`; clean checkouts build in CI |
| `pnpm audit --prod --audit-level high` failed on two high advisories in Prisma's CLI tooling | Fixed by overrides in `pnpm-workspace.yaml` (SF-41); the audit passes in CI. One moderate advisory (`file-type`) remains, mitigated (SF-40) |
| The API's `start` script pointed at the wrong file | Fixed: `node dist/main.js` |
| The web app did not pass lint or type-check | Fixed; lint, type-check and build pass in CI |
| Only local-disk file storage existed; `STORAGE_DRIVER=s3` threw at start-up | An S3-compatible driver exists (`apps/api/src/storage/s3.blob-store.ts`). Unverified against a real bucket |
| No structured API logs | Fixed: JSON logs with request ids and redaction (SF-44, SF-46) |
| The CI workflow had never run | It runs on every push; green at `1a68b9c` and `fe97c60` |
| The Playwright job had no suite | Customer and admin suites exist and run in CI |

## Still open

- The application database role owns the tables, so it could drop the audit-log trigger
  (SF-42).
- Uploaded files on the local volume are not covered by the database backup.
- No log shipping, monitoring or alerting.
- Migrations 5 to 8 have not been applied as a non-superuser role outside CI (CI uses the
  `postgres` superuser of its service container).

## Staging prerequisites

| Item | Status |
|---|---|
| Owner approval to deploy to staging | Not given |
| Staging host and domain | Not provided |
| TLS certificate | Automatic via the proxy once a domain exists; not exercised |
| Access restriction | Written in the proxy configuration (allow-list and basic auth); ranges not provided |
| Staging database | Defined in compose; not created |
| ConnectIPS UAT credentials and `.pfx` | Not provided |
| SMTP / SMS credentials | Not provided |
| Google OAuth client id | Not provided |
| Object storage bucket | Not provided; the driver is written but unverified |
| Off-host backup location | Not provided |
| Container images built and run | **Not done** |
| Backup and restore exercised | Locally only; not in a container, not on staging |
| CI | Green at `fe97c60` |

## History

No deployments.
