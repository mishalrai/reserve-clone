# Live Progress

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
