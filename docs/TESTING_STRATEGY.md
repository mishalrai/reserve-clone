# Testing Strategy

Revised 2026-12-22 to match the suites as they exist at commit `fe97c60`. Results are in
TEST_REPORT.md.

## Levels

| Level | Tool | Where | What |
|---|---|---|---|
| Unit | Jest | `apps/api/src/**/*.spec.ts` | Pricing, cancellation policy, state machine, password and TOTP helpers, ConnectIPS signing and parsing, settings cache, storage drivers and upload filter, log redaction |
| Integration / API / database | Jest + Supertest against a real PostgreSQL database | `apps/api/test/*.int-spec.ts` | Every endpoint through the whole application: happy path, validation errors, authorisation, database constraints |
| Concurrency | The same integration suite, with parallel requests | inside `bookings.int-spec.ts`, `payments.int-spec.ts`, `auth.int-spec.ts`, `manage-users.int-spec.ts`, `manage-catalog.int-spec.ts`, `admin-gaps.int-spec.ts` | Simultaneous holds on one vehicle, one promo code spent twice, repeated payment verification, parallel password and second-factor guesses, two reviewers, two invitations |
| Security | The same integration suite, plus browser tests | `admin.int-spec.ts`, `manage-authz.int-spec.ts`, `admin-gaps.int-spec.ts` (route × role matrices); object-level access in `bookings`, `payments`, `users`; `hardening.int-spec.ts`, `logging.int-spec.ts`; `e2e/tests/session-safety.spec.ts`, `security-headers.spec.ts`, `negative.spec.ts`, `admin/roles.spec.ts` | Access by other customers, customers reaching admin routes, privilege between staff roles, mass assignment, rate limits, upload abuse, token reuse, two-person rules, log contents |
| End-to-end | Playwright | `e2e/tests` (customer), `e2e/tests/admin` (admin) | Journeys through the real web app and API with a dedicated database |
| Responsive | Playwright projects at 390, 768, 1280 px (Chromium) | `e2e/tests/responsive`, `e2e/tests/admin/responsive` | No horizontal overflow, key controls reachable, screenshots |
| Accessibility | axe via Playwright | `e2e/tests/a11y.spec.ts`, `e2e/tests/admin/responsive/admin-pages.spec.ts` | No serious or critical violation on key screens |
| Performance | Two plain Node scripts, run by hand | `load/` | Search latency under concurrent users; hold contention |

There are no separate `concurrency*` or `security*` test files: those cases live inside the
suites of the feature they belong to. The web app has no unit tests.

No mocks for the database: integration tests run against `sawari_test` (or
`TEST_DATABASE_URL`), which the suite migrates itself; tables are truncated between test files.

External providers are replaced in tests: email and SMS by the log driver (messages are read
from the delivery table), ConnectIPS by the protocol simulator, Google's token check by a
stub, and S3 by a mocked SDK client. Real financial systems are never touched by tests. The
consequence is stated wherever results are reported: none of those integrations is verified
against the real thing.

## Rules

- A requirement is Verified only when its tests exist, were run, and passed; the test files
  and the result are recorded against it in IMPLEMENTATION_BACKLOG.md, and each run is
  summarised in TEST_REPORT.md with where it ran.
- A result is reported for the environment it ran in and no other. "Passes locally" and
  "passes in CI" are not "passes on staging".
- Testing is risk-based: areas already verified are re-run through the regression suites,
  not re-examined by hand without a reason.
- Every bug fix adds a regression test. Where a fix has none, the finding or backlog row says
  so (currently SF-13, SF-26, SF-32, SF-36, SF-45, SF-48).
- Failure paths are tested as deliberately as success paths: invalid input, expired session,
  forbidden role, unavailable vehicle, expired hold, failed and tampered payment returns.
- A test that documents an open bug is marked as an expected failure with the reason, never
  weakened; the marker is removed when the bug is fixed. None is in force now.
- CI runs lint, type-check, unit, integration, dependency audit and both builds, then the
  whole Playwright suite in development mode: Chromium, the three viewport projects, and
  Firefox and WebKit for the two journey files. The production-build run
  (`E2E_WEB_MODE=prod`), which enables four extra security checks, is run by hand before a
  release; it is not in CI.

## Journeys automated end to end

Customer (`e2e/tests/journey.spec.ts`): open the site → search → vehicle information → reserve
→ register and verify → checkout → pay through the simulator → confirmation → booking history
→ cancel. Other booking types, sign-in flows and negative cases are in the other customer
files.

Admin (`e2e/tests/admin/journey.spec.ts`): sign in with a second factor → add a vehicle with a
photo and a fare → activate it → add an availability block → a customer books with cash →
approve → assign a driver → record cash → start → complete → reconciliation by a second person
→ reports and CSV → audit log.

## Commands

```
pnpm lint            pnpm typecheck
pnpm test            # API unit tests
pnpm test:int        # API integration tests (needs PostgreSQL)
pnpm e2e             # Playwright (starts its own API and web app; needs database sawari_e2e)
E2E_WEB_MODE=prod pnpm e2e    # the same against a production build of the web app
node load/search.mjs <base-url>            # see the top of each load script
```

Details of ports, databases and options: DEVELOPMENT_GUIDE.md.
