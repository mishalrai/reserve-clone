# Live Progress

## Resume here (updated 2026-12-22)

Everything below is committed. Restart the self-paced `/loop` if unattended work is wanted.

Last verified state:
- **API** (`apps/api`): 75 unit + 726 integration tests pass; lint and type-check clean;
  `pnpm audit --prod --audit-level high` passes (one moderate advisory left, mitigated: SF-40).
  The suite also passes with a two-connection database pool.
- **Customer website and admin dashboard** (`apps/web`): lint, typecheck and build pass. The
  website reads live settings from the API (lead time, advance amount, support contact, refund rules).
- **End-to-end suite** (`e2e/`, customer + admin): 175 passed, 0 failed, 24 skipped on Chromium
  plus the 390/768/1280 viewport projects against a production build, run on the merged tree.
  No expected-failure markers remain. WebKit passed both main journeys in dev mode in the
  agent's run. Firefox does not launch on the development machine and has only run on GitHub.
- **CI on GitHub**: green at `1a68b9c` (lint, types, unit, integration, audit, builds, and the
  Playwright job). Later commits: check the latest run.
- **Infrastructure**: restore drill passes locally as a non-superuser role; no Docker image has
  ever been built or run (daemon unavailable); nothing is deployed.

Not done:
- Docker images built and run; staging deployment; staging smoke tests; backup/restore on
  staging. All need Docker and a host from the owner.
- Payment verification against the real ConnectIPS UAT (only the local simulator so far);
  Google sign-in, real email/SMS delivery, S3 storage — all need the owner's credentials.
- Performance: only one local single-machine measurement exists (search p95 7.6 ms at 20
  users, 32.8 ms at 100; hold contention correct). No targets have been set or checked on staging.
- Documents out of date: IMPLEMENTATION_BACKLOG.md (not updated row by row), TEST_REPORT.md,
  SECURITY_REPORT.md, SECURITY_CHECKLIST.md, DEPLOYMENT_GUIDE.md (new env vars, S3, logging,
  restore-drill role, invite flow), API_SPECIFICATION/permissions notes, RELEASE_CHECKLIST.md
  ticks, and the release report.
- Small known gaps: no delete endpoint for vehicle documents; some admin DTOs still answer
  500 (not 400) to `null` on a required field; a hold that has just run out shows as
  "reserved" for up to 20 s until the expiry job marks it; approving a vehicle document does
  not affect listing; double-clicking "Approve" closes the confirm dialog without acting.
- The audit-log trigger does not bind the table owner (SF-42); S3 driver never run against a
  real bucket.
- Open owner decisions: REFERENCE_GAPS.md G-1 to G-5; whether one finance person may both
  approve and settle a refund (currently yes); whether admins may suspend other staff
  (currently super admins only); whether suppliers should get their own login (currently no:
  out of scope per the brief).
- `sawari_dev` and `sawari_demo` hold test accounts and leftovers. Never seed staging from them.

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

1. Bring the documents listed above up to date and write the release report (honest about
   what is unverified and what is blocked).
2. Fix the small known gaps listed above.
3. Set performance targets and re-measure once a staging-like environment exists.
4. Everything else is blocked on the owner: Docker host, staging host and domain, ConnectIPS
   UAT credentials, Google client id, SMTP/SMS, storage bucket.
