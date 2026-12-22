# Live Progress

Last updated: 2026-12-22. Counts come from IMPLEMENTATION_BACKLOG.md and are not rounded up.

## Requirements

| | Count |
|---|---|
| Total | 79 |
| Verified | 5 (all are reference-investigation items, REF-01 to REF-05) |
| Implemented, not yet verified | 0 |
| In progress | 0 |
| Blocked | 1 (OPS-05 staging deployment) |
| Not started | 73 |

Product requirements verified: **0 of 74**.

## Current phase

Phase 2 (architecture and documentation) complete. Phase 3 (implementation) starting with
the API foundation.

## Tests

- Runs so far: none.
- Failing tests: none, because none exist.

## Security

- Open findings: none recorded.
- Reviews carried out: none. The threat model and checklist are design documents; every
  checklist row is unticked.

## Performance

- Targets: not yet set. Measurements: none.

## Blocked

| Item | Blocked on |
|---|---|
| OPS-05 staging deployment | Staging host, domain, approval |
| PAY-03 sandbox verification (implementation is not blocked) | ConnectIPS UAT credentials |
| AUTH-05 live Google check (implementation is not blocked) | Google OAuth client id |
| CUS-02 live email/SMS delivery (implementation is not blocked) | SMTP and SMS credentials |

## Next tasks, in order

1. API foundation: configuration validation, Prisma schema for the narrowed scope, first
   migration with the exclusion constraint, error filter, logging, health.
2. Auth: register, verify, login, refresh rotation, logout, reset, OTP, Google, TOTP; RBAC
   guard; audit log; job worker. Unit and integration tests alongside.
3. Catalogue, search and pricing, with seed data.
4. Booking engine: holds, confirmation, state machine, cancellation; concurrency tests.
5. Payments: cash, ConnectIPS client, simulator, refunds.
6. Admin API.
7. Customer web app, then admin web app.
8. End-to-end, responsive, accessibility, load tests.
9. Security review; CI; containers; staging artefacts.

## Log

| Date | Entry |
|---|---|
| 2026-12-22 | Reference investigated in a browser; nothing submitted on it. |
| 2026-12-22 | First documentation set written; workspace and API dependencies installed; draft schema written. |
| 2026-12-22 | Owner supplied a refined brief. Scope narrowed (TD-10); documentation restructured (TD-11). |
