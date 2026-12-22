# Live Progress

## Resume here (updated 2026-12-22, end of session 1)

Everything described below is committed unless stated. The self-paced `/loop` is stopped and
must be restarted by the owner if unattended running is still wanted.

State:
- **API**: complete. Last full run 51 unit + 670 integration tests passing, lint and
  type-check clean. (Commits `fe8a034` to `07b6244` had one failing test in the user-management
  suite, caused by the reset-link change and missed because only the auth suite was run.)
- **Customer website (`apps/web`)**: committed. Built by a parallel agent, which reported
  exercising search → hold → checkout → payment (simulator) → booking → cancel in Chromium
  against the real API, and no horizontal overflow on 16 pages at 390/768/1280 px. Verified
  here: lint, typecheck and build pass. It has **no automated tests of its own yet**.
- **Infrastructure**: committed; restore drill passed locally; no Docker image ever built or run.
- **CI workflows (`.github/`)**: **uncommitted on purpose** — never executed, and
  `pnpm audit --prod --audit-level high` fails on two transitive advisories (`effect`,
  `deepmerge-ts`, via Prisma's config package). Fix with overrides or a Prisma upgrade, then commit.

Not started: admin dashboard UI; Playwright end-to-end, responsive and accessibility suites
(`e2e/`); staging deployment.

Open items:
- SF-35: `infra/scripts/verify-restore.sh` runs as the database superuser.
- SF-37, SF-38 and the web half of SF-39 (web sign-out and cross-tab session fixes) are coded but have only passed lint, typecheck and build. They need browser tests: sign out with the network cut then reload; sign in as a second account in another tab.
- API gaps the website ran into: no public settings endpoint (advance %, hold minutes, lead
  time, support contact are hard-coded or from env in the web app); the booking view lacks
  `tourPackageId`, `hourlyPlanId`, `hotDealId` and the applied promo code; one `sort` parameter
  only; no location-by-id lookup; a cash hot-deal booking takes the deal off sale while still
  unconfirmed; the FAQ page reads only the first 20 FAQs.
- Website paths written but not exercised: Google sign-in, phone-code sign-in, emailed
  step-up code, the refresh-race retry, result pagination, real vehicle photos.
- `STORAGE_DRIVER=s3` is accepted by configuration but throws at start-up; uploads are on
  local disk and not covered by the database backup. API logs are not structured.
- The audit log has no database-level append-only rule; settings are cached per process for
  10 s; new staff are invited through the 30-minute reset link.
- The dev database holds leftovers from manual testing (a test customer, a closed account).

First steps on resume: `git status`; re-run the API checks (`pnpm test`, `pnpm test:int`,
eslint, tsc in `apps/api`) and the web gates (`pnpm --filter @sawari/web lint typecheck build`);
then take the next task below.

Working agreements from the owner: several agents may run in parallel on this project; keep
going without waiting for prompts; staging only; the owner's reservenepal.com session was used
read-only and nothing may be submitted there.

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

## Next tasks, in order

1. Fix the audit failures and commit the CI workflows.
2. API: public settings endpoint; add the missing fields to the booking view; location lookup by id.
3. Admin dashboard UI in `apps/web` (staff sign-in with second factor, then every admin API area).
4. Playwright suites in `e2e/`: customer and admin journeys, negative cases, responsive at 390/768/1280, accessibility.
5. Structured logging, S3 storage driver, restore drill as a non-superuser, audit-log protection.
6. Build and run the Docker images where Docker is available; staging deployment once the owner provides a host.
7. Update IMPLEMENTATION_BACKLOG.md row by row, TEST_REPORT.md, SECURITY_REPORT.md, release report.
