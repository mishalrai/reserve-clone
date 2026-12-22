# Test Report

Last updated: 2026-12-22, for commit `fe97c60`.

Every number below is taken from a run that can be pointed to: a GitHub Actions run, a command
run for this update, or `docs/LIVE_PROGRESS.md` for runs made earlier on the development
machine. A suite that was not executed in an environment is not listed as passing there.

## Summary

| Suite | Tests | Last result | Where it ran |
|---|---|---|---|
| API unit (`apps/api/src/**/*.spec.ts`, 8 files) | 75 | 75 passed | GitHub CI run 51028902223 at `fe97c60`; also `pnpm test` locally on 2026-12-22 for this update |
| API integration (`apps/api/test/*.int-spec.ts`, 15 files) | 726 | 726 passed | GitHub CI run 51028902223 at `fe97c60`, PostgreSQL 16 service container; also locally (LIVE_PROGRESS.md) |
| End-to-end, development-mode web app, all six projects | 203 | 175 passed, 0 failed, 28 skipped | GitHub CI run 51028902223 at `fe97c60` |
| End-to-end, production build of the web app, Chromium and three viewports | 199 | 175 passed, 0 failed, 24 skipped | Local machine (LIVE_PROGRESS.md); not repeated for this update |
| Lint, type-check, API build, web build | | passed | GitHub CI run 51028902223 |
| Dependency audit, `pnpm audit --prod --audit-level high` | | passed; one moderate advisory reported (SF-40) | GitHub CI run 51028902223 |

Nothing has been tested on staging, in a container, or against a real payment gateway, email
or SMS provider, Google, or S3 bucket.

## Runs

| Date (UTC) | Commit | Where | Scope | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|---|---|
| 2026-12-22 09:33 | `ab281b8` | GitHub CI 51023330027 | all | | | | Cancelled by the next push before finishing |
| 2026-12-22 09:34 | `99ac31b` | GitHub CI 51023657844 | lint, types, unit, integration | | | | **Failed in the integration step**; later steps and the Playwright job did not run. Cause: SF-49 |
| 2026-12-22 09:41 | `1a68b9c` | GitHub CI 51024851760 | unit | 75 | 0 | 0 | |
| | | | integration (14 files) | 706 | 0 | 0 | |
| | | | Playwright (customer suite only; the admin suite did not exist yet) | 84 | 0 | 4 | Development mode; Chromium, viewports, Firefox and WebKit journey |
| 2026-12-22 10:01 | `fe97c60` | GitHub CI 51028902223 | unit | 75 | 0 | 0 | |
| | | | integration (15 files) | 726 | 0 | 0 | |
| | | | Playwright (customer and admin) | 175 | 0 | 28 | Development mode; all six projects. No test needed a retry |
| 2026-12-22 | `fe97c60` working tree | Local (macOS) | Playwright, `E2E_WEB_MODE=prod`, Chromium + three viewports | 175 | 0 | 24 | From LIVE_PROGRESS.md |
| 2026-12-22 | `fe97c60` | Local (macOS) | unit, `pnpm test` in `apps/api` | 75 | 0 | 0 | Run while writing this report |
| 2026-12-22 | `fe97c60` | Local (macOS) | integration, with a two-connection database pool | all | 0 | | From LIVE_PROGRESS.md and SF-49; count not recorded separately |

The integration and end-to-end suites were not re-run locally for this report, because other
work shares those databases.

## What each suite covers

### API unit tests (no database)

| File | Covers |
|---|---|
| `auth/password.spec.ts` | Argon2id hashing; weak-password rules |
| `auth/totp.spec.ts` | Base32; accepted and rejected time steps |
| `bookings/booking-rules.spec.ts` | State machine; customer refund policy |
| `pricing/pricing.spec.ts` | Transport cost per service, promo discount, totals, amount due now |
| `payments/connectips.spec.ts` | Gateway form and signature, validation request, parsing of the validation answer |
| `settings/settings.service.spec.ts` | Cache lifetime, invalidation, the public subset |
| `storage/storage.spec.ts` | S3 driver with the SDK mocked; storage configuration; the upload pre-filter (SF-40) |
| `common/logging.spec.ts` | Redaction, log levels, request ids, the production rule for body logging |

### API integration tests (real PostgreSQL, HTTP through the whole application)

| File | Covers |
|---|---|
| `auth.int-spec.ts` | Registration and verification, password, one-time-code and Google (stub) sign-in, sessions and refresh rotation, password reset and change, staff second factor, 15 regression tests from the security review, rate limiting |
| `bookings.int-spec.ts` | Search for every service, holds and their concurrency, the exclusion constraint itself, expiry, confirmation, promo codes, cancellation and refund quote, hot deals |
| `payments.int-spec.ts` | The full simulated ConnectIPS path, advance payments, repeated and simultaneous verification, declined and forged returns, amount mismatch, late success, surplus, attempt limits |
| `users.int-spec.ts` | Profile, phone verification, identity documents and file serving, account deletion and step-up confirmation |
| `admin.int-spec.ts` | Permission matrix for fleet and operations routes; fleet; booking operations; cash; refunds and reconciliation with the two-person rules; customer verification |
| `admin-gaps.int-spec.ts` | Vehicle documents (upload, queue, review, file access), clearing optional fields with null, the driver picker |
| `manage-authz.int-spec.ts` | Permission matrix for every remaining admin route and every role; role boundaries |
| `manage-catalog.int-spec.ts` | Locations, routes and fares, vehicle types, hourly plans, tour packages, hot deals |
| `manage-promotions.int-spec.ts` | Promo codes and redemptions |
| `manage-users.int-spec.ts` | User listing, suspension, roles, second-factor reset, staff creation and invitations |
| `manage-platform.int-spec.ts` | Audit viewer, settings, reports and CSV, dashboard |
| `content.int-spec.ts` | Pages, FAQs, newsletter |
| `hardening.int-spec.ts` | Public settings, settings freshness across instances, location lookup, booking view fields, the audit trigger, hot deals returning to sale |
| `jobs.int-spec.ts` | The job queue, retries, time-zone independence, readiness |
| `logging.int-spec.ts` | One JSON line per request without secrets; request ids; the 500 response |

Tests use the log drivers for email and SMS, the payment simulator, local-disk storage and a
stub in place of Google's token check.

### End-to-end tests (Playwright; real web app, real API, dedicated database)

Customer suite, `e2e/tests/`:

| File | Covers |
|---|---|
| `journey.spec.ts` | Search, register, verify, pay through the simulator, view and cancel the booking |
| `services.spec.ts` | Cash booking, round trip, self-drive (refused without a licence), tour package, hourly, hot deal |
| `auth.spec.ts` | Password and code sign-in, sign-out, forgot password, guarded account pages, session restore on reload |
| `negative.spec.ts` | Search validation, hold expiry, declined payment, the success address with a wrong or foreign reference, two customers and one vehicle, double clicks, other customers' pages, promo codes, a fake PNG, re-registration |
| `session-safety.spec.ts` | Sign-out while offline, two tabs with two accounts, a leftover refresh cookie (SF-37, SF-38, SF-39) |
| `search-filters.spec.ts` | Quick successive filter changes |
| `security-headers.spec.ts` | Headers on pages and API responses, cross-site refresh; on a production build also the strict policy and that API documentation is unreachable |
| `responsive/pages.spec.ts` | Eight screens at 390, 768 and 1280 px |
| `a11y.spec.ts` | axe on nine customer states |

Admin suite, `e2e/tests/admin/`:

| File | Covers |
|---|---|
| `sign-in.spec.ts` | Password and authenticator code, wrong and reused codes, enrolment, recovery codes, redirects, customers kept out, sign-out |
| `roles.spec.ts` | For each of the five roles: the navigation it sees, the no-access state elsewhere, and API refusals; a role cannot raise itself |
| `journey.spec.ts` | Add and activate a vehicle with photo, fare and block; a customer's cash booking approved, driver assigned, cash recorded, started, completed; reconciliation by a second person; reports and CSV; audit log |
| `refunds.spec.ts` | Staff cancellation with refund, approval and settlement by finance, the customer's view |
| `verification.spec.ts` | Licence review unlocking self-drive; no self-review |
| `invitations.spec.ts` | Invite, re-invite, accept, enrol, sign in; who may invite |
| `settings-promotions-content.spec.ts` | Changing the hold time, invalid settings, a promo used at checkout, content pages published and unpublished |
| `negative.spec.ts` | Session expiry mid-use, double-click on approve, cash over the balance, the CSV download, own-booking rules |
| `responsive/admin-pages.spec.ts` | Seven admin screens at three widths, with axe |

Admin screens that no browser test operates (they are only opened by `roles.spec.ts`): the six
catalogue and pricing screens, suppliers, FAQs, newsletter, and the vehicle-documents panel.

### Skipped tests

All skips are conditions written into the tests, not failures:

- 21: "nothing beyond the known violations" on admin screens. These run only when a screen has
  a recorded known violation; none has, so the strict test beside each one does the work.
- 2: the navigation-drawer checks at 1280 px, where there is no drawer.
- 1: the "no-access" test for SUPER_ADMIN, which has no forbidden section.
- In development mode only, 4 more: the production-build checks in `security-headers.spec.ts`.
  **These four have therefore never run on GitHub**; they passed in the local production-build
  run.
- On a production build, the WebKit journeys skip (WebKit will not load a production build
  over plain http). The local production-build run did not include the Firefox and WebKit
  projects at all.

## Browsers actually exercised

| Browser | What ran | Where |
|---|---|---|
| Chromium | Everything, development mode and production build | GitHub CI and locally |
| Chromium at 390, 768, 1280 px | The responsive and accessibility files | GitHub CI and locally |
| Firefox | Only `journey.spec.ts` and `admin/journey.spec.ts`, development mode | **GitHub CI only** (at `1a68b9c` the customer journey; at `fe97c60` both). Firefox does not launch on the development machine and has never run locally |
| WebKit | The same two journey files, development mode | GitHub CI at `fe97c60` (both) and `1a68b9c` (customer); locally in development mode (LIVE_PROGRESS.md) |

Not exercised: any real Safari, any mobile browser or device, any browser against a production
build other than Chromium. The viewport projects are Chromium with a smaller window and touch
enabled, not mobile browsers.

## Accessibility

Automated only: axe-core, counting serious and critical violations.

- Customer site: nine states (home, home with suggestions and date picker open, search
  results, vehicle information dialog, checkout, sign-in dialog, bookings and booking detail,
  empty bookings, profile). No serious or critical violation; no known-violation list is in
  force.
- Admin: sign-in, dashboard, bookings, booking detail, vehicle form, reports and the
  navigation drawer, each at three widths. No serious or critical violation.
- Three earlier findings were fixed in the application rather than waived: the price
  breakdown's definition list, the account button's accessible name, and the contrast of the
  admin menu headings. The comments at the top of the two test files still describe them as
  known bugs; the lists they refer to are empty.

Not done: manual keyboard walkthrough, screen-reader testing, or any review against WCAG
criteria that axe cannot check automatically.

## Load measurement

One measurement, by hand, on **one laptop**: the load generator, one API process (production
build, port 4100, rate limiting off, worker off) and PostgreSQL shared the machine, over
loopback, with the 26-vehicle seed catalogue, no TLS and no proxy.

| Test | Requests | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
| Search, 20 concurrent users, 15 s | 56,343 | 3,756 /s | 5.3 ms | 7.6 ms | 9.0 ms | 0 |
| Search, 100 concurrent users, 15 s | 61,073 | 4,072 /s | 25.0 ms | 32.8 ms | 37.3 ms | 0 |
| Hold contention, 25 customers × 5 rounds | 125 | | 58 ms | 147 ms | 177 ms | 0 unexpected |

In every contention round exactly one customer got the vehicle (201) and the other 24 were
told it was unavailable (409); there was no double booking.

Caveats. These numbers say the code path is sound on a small catalogue. They say nothing about
staging hardware, network latency, TLS, a realistic catalogue size, or sustained load. The
table was recorded in DEPLOYMENT_STATUS.md before the connection-starvation fix (SF-49); no
later measurement is recorded. No performance targets have been set, so none can be said to
be met.

## Defects found by tests, and their fixes

| Found by | Defect | Fix | Reference |
|---|---|---|---|
| Integration suite | Raw SQL compared UTC timestamps with `now()`; on a database session not in UTC, account locks ran 5 h 45 min long and running jobs could be reclaimed | All raw SQL uses `timezone('UTC', now())`; rule written in `common/time.ts` | SF-16; commit `629ec20` |
| First full CI run | With a small connection pool, customers racing for one vehicle got 500 instead of 409: pricing inside the hold transaction needed a second connection | Pricing on the transaction's connection; longer transaction limits; 503 `BUSY` for a busy database | SF-49; commit `1a68b9c` |
| Customer e2e suite | Two filter changes in quick succession dropped the first | Fixed in the search results component; `search-filters.spec.ts` | commit `ab281b8` |
| Customer e2e suite (axe) | Invalid definition list in the price breakdown; account button's name did not contain its visible text | Fixed in the web app | commit `ab281b8` |
| Customer e2e suite | API documentation reachable through the website's proxy | Website forwards only `/api/v1` | SF-47; commit `ab281b8` |
| Admin e2e suite (axe) | Admin menu headings below the contrast requirement | Colour changed | commit `fe97c60` |
| Admin e2e and integration work | Duplicate route creation answered with an unclear error; optional fields could not be cleared; booking staff could not pick a driver without the drivers permission | 409 `ROUTE_EXISTS`; `null` clears optional fields; `GET /admin/assignable-drivers` | commit `fe97c60` |
| Clean checkout for CI | `.gitignore` pattern `storage/` also ignored `apps/api/src/storage/`, so a clean checkout did not compile | Pattern anchored to the upload directories | commit `0bf712a` |
| A test of the reset flow | A user-management test had been broken since the reset link moved to the URL fragment | Test corrected | commit `9c0df59` |

Nine end-to-end tests were at one point marked as expected failures to document open bugs
(commit `7e319b9`). The bugs were fixed and the markers removed (`ab281b8`). None remains.

## Known failing tests

None in the runs above.

## Gaps

- **No staging run of anything.** No smoke test, no test behind TLS or the proxy.
- **Payments only against the simulator.**
- Real email, SMS, Google sign-in and S3 have never been exercised.
- The web app has no unit tests; its logic (redirect validation, settings parsing, Markdown
  rendering, time formatting) is covered only where a browser test happens to pass through it.
- The notification routes and screen, the account security screen, the multi-city prompt, the
  catalogue admin screens and the vehicle-documents panel have no test that operates them.
- Redirect-target validation (SF-36, SF-48) has no automated test.
- Security, session and negative browser tests are Chromium only.
- The four production-build security checks do not run in CI.
- No coverage measurement has been taken.
- Database check constraints other than the exclusion constraint have no direct test.
- Backup and restore scripts are checked by hand, not by a test.
- Load: one informal measurement; no targets; nothing since SF-49.
