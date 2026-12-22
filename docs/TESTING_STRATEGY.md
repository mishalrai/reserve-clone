# Testing Strategy

## Levels

| Level | Tool | Where | What |
|---|---|---|---|
| Unit | Jest | `apps/api/src/**/*.spec.ts` | Pricing, cancellation policy, state machine, token and signature helpers, validators |
| Integration / API / DB | Jest + Supertest against a real PostgreSQL test database | `apps/api/test/**/*.int-spec.ts` | Every endpoint: happy path, validation errors, authorisation matrix, database constraints |
| Concurrency | Jest, parallel requests | `apps/api/test/concurrency*.int-spec.ts` | Simultaneous holds on one vehicle, duplicate hold requests, duplicate payment callbacks |
| Security | Jest + Supertest | `apps/api/test/security*.int-spec.ts` | IDOR, customer reaching admin routes, privilege escalation between staff roles, mass assignment, rate limits, upload abuse, token reuse |
| End-to-end | Playwright (Chromium, Firefox, WebKit) | `e2e/tests` | Customer and admin journeys through the real web app and API |
| Responsive | Playwright projects at 390, 768, 1280 px | `e2e/tests/responsive` | No horizontal overflow, key controls reachable, screenshots |
| Accessibility | axe via Playwright | `e2e/tests/a11y` | No serious or critical violations on key pages |
| Performance | autocannon scripts | `load/` | Search, hold creation under concurrency, latency percentiles |

No mocks for the database: integration tests run against `sawari_test`, migrated from
scratch, truncated between test files.

External providers are replaced by their development drivers in tests (email and SMS are
captured to the delivery log; ConnectIPS by the protocol simulator). Real financial systems
are never touched by tests.

## Rules

- A requirement is Verified only when its tests exist, were run, and passed; the tests and
  the result are recorded against it in IMPLEMENTATION_BACKLOG.md, and each run is summarised
  in TEST_REPORT.md.
- Testing is risk-based: areas already verified are re-run through the regression suites,
  not re-examined by hand without a reason.
- Every bug fix adds a regression test.
- Failure paths are tested as deliberately as success paths: invalid input, expired session,
  forbidden role, unavailable vehicle, expired hold, failed and tampered payment callbacks.
- CI runs lint, type-check, unit, integration, dependency audit, build, then E2E on
  Chromium; the full three-browser matrix runs before a staging release.

## Journeys automated end to end

Customer: open site → search → filter → vehicle information → hold → register or sign in →
checkout → sandbox payment → confirmation → booking history → cancel.

Admin: sign in with MFA → add vehicle → set pricing → add availability block → view booking
→ update status → review payment → export report.

## Commands

```
pnpm lint            pnpm typecheck
pnpm test            # API unit tests
pnpm test:int        # API integration tests (needs PostgreSQL)
pnpm e2e             # Playwright (starts API and web)
pnpm load            # load scripts against a running stack
```
