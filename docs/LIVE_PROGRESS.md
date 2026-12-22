# Live Progress

## Resume here (session ended 2026-12-22, by the owner, mid-work)

The session was stopped while two background agents were still working. Their output is in
the working tree, **uncommitted and unverified**. Do not assume any of it works.

| Path | What it is | State when the session ended |
|---|---|---|
| `apps/web/` | Customer website (Next.js) | **Uncommitted.** Agent was stopped before reporting. Known to fail lint and typecheck (`src/lib/api.ts:182`, `src/components/auth/auth-forms.tsx:109`); `/` returned 404 in a scratch build |
| `.github/workflows/` | CI and manual staging-deploy skeleton | **Uncommitted on purpose**: never executed, and CI would be red today (see below) |
| `pnpm-lock.yaml` | Changed by the web app's dependency install | **Uncommitted**; commit together with `apps/web` |
| `infra/`, `.dockerignore`, `load/`, `apps/api/prisma/seed.ts`, deployment docs | Infrastructure agent's work | **Committed.** Verified by that agent: seed is idempotent; backup/restore drill passed on PostgreSQL 16; compose file and Caddyfile parse; load scripts ran locally. **Not verified:** no Docker image was ever built or run (daemon not running) |

Open items reported by the infrastructure agent, not yet done:
- `pnpm audit --prod --audit-level high` fails on two transitive advisories (`effect`, `deepmerge-ts`, via Prisma's config package) plus a moderate one in `file-type`. Needs overrides or a Prisma upgrade before CI can be green.
- `STORAGE_DRIVER=s3` passes configuration checks but throws at start-up; only local disk storage exists, and the database backup does not cover uploaded files.
- API logs are not structured (`nestjs-pino` is installed but not wired in).
- On staging, basic auth can protect pages only (the API uses the Authorization header); the IP allow-list covers everything.
- Web configuration (`API_ORIGIN`, CSP origins, `NEXT_PUBLIC_*`) is fixed at build time.

Open security finding on the uncommitted website (must be fixed before `apps/web` is committed):
- `apps/web/src/components/auth/auth-page.tsx`, `safeNext`: the post-sign-in redirect target is
  checked with string tests only (control characters such as tab or newline inside the value
  are not rejected). Parse it with `new URL(value, base)`, require the same origin, reject
  control characters and backslashes, and return only path + query + hash.

- The reset-password email now puts the token in the URL fragment (`/reset-password#token=…`);
  the web page must read it from `location.hash`, not the query string.
- Open: `infra/scripts/verify-restore.sh` runs as the database superuser (SF-35).

Local load numbers from that agent (one laptop, loopback, 26 vehicles; indicative only):
search p95 7.6 ms at 20 users and 32.8 ms at 100 users, no errors; 25 customers racing for
one vehicle over 5 rounds gave exactly one success per round.

First steps on resume:
1. `git status` and `git log --oneline | head` — the API was last fully tested at `aa85970` (51 unit + 669 integration tests passing). A later commit added two source files that `.gitignore` had been hiding (`apps/api/src/storage/`); before that fix a clean checkout did not compile.
2. Re-run the API checks to confirm the baseline: in `apps/api`, `pnpm test`, `pnpm test:int`, `npx eslint "src/**/*.ts" "test/**/*.ts"`, `npx tsc --noEmit -p tsconfig.json`.
3. Finish the website: fix its lint and type errors, get `pnpm --filter @sawari/web build` passing, try it against the API, then commit it with the lockfile. Fix the audit failures, then commit the workflows.
4. Then continue with "Next tasks" below. The admin dashboard UI and Playwright tests have not been started and need the website first.

Working agreements from the owner in this session: several agents may be run in parallel for
this project; keep going without waiting for prompts (a self-paced `/loop` was in use and
must be restarted after a restart); staging only; the owner's reservenepal.com session was
used read-only and nothing may be submitted there.

Known gaps not yet addressed: the audit log has no database-level append-only rule; settings
are cached per process for 10 s; new staff are invited through the 30-minute reset link;
the automated security review had not yet reported on admin part 2 (`manage.*`, `content`).

---

Updated 2026-12-22 (end of session 1). Counts are from IMPLEMENTATION_BACKLOG.md; a
requirement is "Verified" only when its automated tests ran and passed.

## Phase

Phase 3/4 in progress: API. Web app, admin API, admin UI, E2E, CI and deployment not started.

## What exists and is tested (API only)

| Area | State | Evidence |
|---|---|---|
| Reference investigation | Done for observable parts | `docs/reference-analysis/` |
| Database schema, migrations, constraints | Implemented, tested | exclusion-constraint test in `bookings.int-spec` |
| Auth: register, verify, password, emailed/SMS code, Google (stubbed verifier in tests), sessions, staff TOTP | Implemented, tested | `auth.int-spec` (51 tests) |
| Job queue, notifications (in-app + email/SMS log driver) | Implemented, tested | `jobs.int-spec`, parts of `auth.int-spec` |
| Catalogue reads, search with availability and pricing | Implemented, tested | `bookings.int-spec` › search |
| Holds, expiry, checkout, promo codes, customer cancellation, hot deals | Implemented, tested | `bookings.int-spec` |
| Profile, phone verification, identity documents (private storage), account deletion | Implemented, tested | `users.int-spec` |
| Admin: suppliers, drivers, vehicles, photos, fares, availability blocks; booking approve/reject/cancel/driver/start/complete/no-show; cash; refunds; reconciliation; document review | Implemented, tested incl. a permission matrix over every route | `admin.int-spec` |
| Admin part 2: catalogue, promotions, users and roles, audit viewer, settings, reports with CSV, dashboard; public content pages, FAQs, newsletter | Implemented, tested incl. a 58-route permission matrix | `manage-*.int-spec`, `content.int-spec` |
| Payments: ConnectIPS client, simulator, verification, late/duplicate handling | Implemented, tested against the simulator only | `connectips.spec`, `payments.int-spec` |

Last full run: **51 unit, 669 integration, all passing**; lint and type-check clean.

## Not started

- API: S3 storage driver (local disk only so far), content pages, newsletter, every admin endpoint (vehicles, suppliers, drivers, bookings, cash payments,
  refunds, promotions, catalogue management, users, reports, audit viewer, settings), seed data.
- Web app (customer site and admin dashboard) — nothing exists.
- Playwright E2E, responsive and accessibility checks, load tests.
- Dockerfiles, CI pipeline, backup/restore scripts, staging deployment.

## Failed tests

None in the last run.

## Open security findings

- SF-11 (Low, accepted): the daily cap on wrong one-time-code guesses can be used to pause
  code sign-in for a known address for a day; the emailed reset link stays available.
- 29 other findings fixed and covered by regression tests (SECURITY_FINDINGS.md).
- Not yet reviewed: search/catalogue, storage, admin part 2 (catalogue, users, reports, content).
- Known gaps noted by the admin work, not yet addressed: the audit log is append-only by convention only (no database rule); settings are cached per process for 10 s; new staff are invited through the 30-minute password-reset link.

## Blocked (needs the owner)

ConnectIPS UAT credentials, Google OAuth client id, SMTP, SMS provider, object storage,
staging host. See RELEASE_CHECKLIST.md.

## In progress (parallel agents, unmerged)

- Customer web app (`apps/web`).
- Infrastructure: seed data, Dockerfiles, CI workflow, backup/restore scripts, load scripts, deployment guide.

## Next tasks, in order

1. API: admin module — vehicles, suppliers, drivers, availability blocks, catalogue and
   pricing, bookings (approve/reject/assign/start/complete/no-show/cancel, with a deadline
   for pending confirmations), cash payments, refunds, promotions, users (revoke sessions on
   role change), reports with CSV export, audit viewer, settings. Authorisation matrix tests.
2. API: content pages, FAQ, newsletter; seed script with synthetic data; OpenAPI check.
3. Web: Next.js app — design tokens, home/search widget, results, vehicle info, hot deals,
   auth dialogs, checkout with countdown, payment return, account pages; then admin UI.
4. Playwright journeys (customer, admin), responsive and accessibility checks.
5. Load tests, Dockerfiles, CI, backup/restore, deployment guide; update all status docs.
