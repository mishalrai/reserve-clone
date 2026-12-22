# Security Report

Last updated: 2026-12-22, for the code at commit `fe97c60`.

## Summary

The application has been through a security review that ran alongside development, and 50
findings were recorded and dealt with. That review was automated and internal. **There has
been no penetration test, no independent review, and no testing on a deployed system**, and
payments have only ever run against a simulator. This report says what was looked at, what
was found, what was accepted, and what has not been tested. It is not an assurance statement.

| | |
|---|---|
| Findings recorded | 50 (SF-01 to SF-50) |
| Open critical or high findings | 0 |
| Findings with something accepted or left as a stated limit | 4 (SF-11, SF-27, SF-40, SF-42) |
| Checklist controls with test evidence | 57 of 79 (SECURITY_CHECKLIST.md) |
| Dependency audit | Passes at high and critical; one moderate advisory remains, mitigated in code |
| Penetration test | Not done |
| Security testing on staging | Not done; there is no staging |

## Scope reviewed

- **API** (`apps/api`): authentication, sessions, second factor, one-time codes,
  notifications, search and bookings, pricing, promo codes, payments and the simulator,
  profile, uploads and file serving, account deletion, the whole admin API (fleet, booking
  operations, cash, refunds, reconciliation, document review, catalogue, promotions, users and
  roles, invitations, audit viewer, settings, reports), logging, configuration, dependencies.
- **Web** (`apps/web`): session handling in the browser, sign-in and sign-out, redirect
  targets, the `/api/v1` proxy, security headers, the admin sign-in.
- **Infrastructure files** (`infra`, `.github`): reverse-proxy rules, the restore drill,
  CI permissions and action pinning. Read as configuration only; none of it has run except
  the CI workflow and, locally, the backup and restore scripts.

The footer of SECURITY_FINDINGS.md still lists the reviewed areas as "auth, notifications,
bookings, payments, users". That line was not updated as the review went on; the findings
themselves (SF-26 onward) show that the admin API, storage, logging, the web app and the
infrastructure files were reviewed too.

## Method

1. **Automated review of each commit**, looking for authentication, authorisation, race,
   business-logic and data-exposure problems. Each issue was recorded in SECURITY_FINDINGS.md
   and fixed, normally with a regression test named in the Verification column.
2. **The test suites**, which include security cases by design: a permission matrix over every
   admin route for every role, object-level access tests, concurrency tests for holds, promo
   codes, lockouts and payments, upload abuse, log redaction, and browser tests of session
   safety and headers. Results are in TEST_REPORT.md. Two findings came from tests rather than
   review: SF-16 (integration suite) and SF-49 (the first CI run).
3. **Dependency audit** in CI: `pnpm audit --prod --audit-level high`.

What this method cannot show: anything that needs an attacker's creativity against a running
system, anything in the interaction with real providers, and anything about infrastructure
that has not been started.

## Findings by severity and status

Counted from SECURITY_FINDINGS.md.

| Severity | Count | IDs |
|---|---|---|
| Critical | 0 | |
| High | 8 | SF-01, SF-02, SF-09, SF-14, SF-16, SF-17, SF-24, SF-40 |
| Medium | 39 | all others |
| Low | 3 | SF-32, SF-43, SF-44 |
| Info | 0 | |

SF-16 is recorded as "High (functional)" and SF-49 as "Medium (availability)". SF-11 is
recorded as Medium; the part of it that was accepted is rated Low in its own row.

| Status | Count | IDs |
|---|---|---|
| Fixed | 46 | all others (includes SF-41, fixed by a dependency override, and SF-50, fixed before commit) |
| Fixed in part, remainder accepted | 2 | SF-11, SF-27 |
| Fixed, with a stated limit | 1 | SF-42 |
| Mitigated, not fixed | 1 | SF-40 |
| Open | 0 | |

How the fixes are evidenced, from the Verification column:

- 40 name an automated test that exists in the suites.
- 3 rest on code inspection only: SF-13 (timing at email verification), SF-26 (pricing
  permission on vehicle rate and discount; no role holds one permission without the other, so
  it cannot be exercised through a role), SF-32 (revenue hidden from roles without the reports
  permission).
- SF-34: the proxy's block on API documentation has never run. The related web-proxy fix
  (SF-47) is covered by a browser test on a local production build.
- SF-35: verified by running the restore drill by hand, locally.
- SF-36: checked by hand against nine inputs; no automated test.
- SF-45: the existing suites pass; no test aims at the specific stale-invitation case.
- SF-48: lint, type-check and the normal admin sign-in tests; no test of hostile redirect values.
- SF-41: the audit result in CI. (SF-40 has the audit result and a regression test, and is
  counted among the 40.)
- SF-49: reproduced and re-checked by running the integration suite locally with a
  two-connection pool; there is no dedicated test, and CI runs with the default pool size.

Three rows in SECURITY_FINDINGS.md are out of date in their wording, not in substance:
SF-37, SF-38 and SF-39 still say "not yet browser-tested", while the same rows name
`e2e/tests/session-safety.spec.ts`, which exists and passes (Chromium). SF-50 cites the admin
end-to-end suite as verification, but no browser test touches vehicle documents; its evidence
is `apps/api/test/admin-gaps.int-spec.ts` alone.

## Accepted and mitigated items

| ID | What remains | Why it was accepted | What would close it |
|---|---|---|---|
| SF-11 | Anyone who knows an address can use up its daily allowance of wrong one-time-code guesses (15) and so pause code sign-in and email verification by code for that address for up to a day | Limiting guesses per address is what stops a six-digit code being brute-forced; that protection was preferred over the availability of this one path. Password sign-in and the emailed reset link are unaffected | A captcha or proof-of-work on code entry, or per-device rather than per-address counting |
| SF-27 | The same finance person may approve a refund and then record its settlement | The request always comes from someone else (the customer, or the member of staff who cancelled), so two people are already involved. Requiring a third does not fit a small team | The owner's decision. Enforcing a different settler is a small change in `settleRefund` |
| SF-40 | `file-type` 16 has a known hang (GHSA-5v7r-6r5c-r473) on a crafted file. The package is not upgraded and `pnpm audit` still reports it as moderate | The fixed versions are ESM-only and cannot be loaded by the API as it is built. Only buffers that begin with a JPEG, PNG, WebP or PDF signature are passed to the detector, so the vulnerable parser is not reached; a regression test sends the crafted header | Moving the API to ESM or replacing the detector, then removing the pre-filter's role as a mitigation |
| SF-42 | The audit table's trigger refuses UPDATE and DELETE, but the table's owner or a superuser can drop the trigger, and TRUNCATE is not blocked. In the compose design the application's role owns the tables | Closing it needs the application to connect as a role that does not own the table, which changes how migrations and the application role are set up. Left for the staging set-up | A separate owner role for migrations and a restricted application role; revoke TRUNCATE |

Other decisions that limit a control, recorded in TECHNICAL_DECISIONS.md: staff suspension is
super admin only (TD-25); the payment simulator is allowed on staging (TD-08); settings can be
up to 2 seconds stale on another instance (TD-16).

## What has NOT been security-tested

- **No penetration test** and no dynamic scanning (no ZAP, Burp or similar) of the running
  application. No fuzzing.
- **No staging.** Nothing has been tested behind TLS, behind the reverse proxy, with the
  allow-list or basic auth, or with production-mode cookies (`Secure`) end to end.
- **Payments: simulator only.** The simulator was written by this project from the published
  ConnectIPS format. The real gateway's behaviour, its error cases, its signature check and
  its validation response have never been seen.
- **S3 storage driver**: unit-tested with the SDK mocked; never run against a bucket. Bucket
  policy, encryption and access behaviour are unverified.
- **Reverse-proxy configuration** (`infra/Caddyfile`): validated for syntax, never run.
  Includes the block on `/api/docs*`, the allow-list and basic auth.
- **Container hardening** (non-root, read-only filesystem, dropped capabilities, private
  database network): written, never built or run.
- **Real email and SMS delivery, and real Google sign-in**: never run. The Google token check
  is replaced by a stub in tests.
- **Secrets in git history**: no secret scanner has been run.
- **Browser coverage of security behaviour**: the session-safety, header and negative tests
  run on Chromium only. Firefox and WebKit run only the two journey tests.
- **Redirect-target validation** in the web app (SF-36, SF-48) has no automated test.
- **Load as an attack**: no test of resource exhaustion beyond the rate-limit tests. Rate
  limits are per process.
- **Backups**: no test of who can read dumps or how they are stored off the host.

## Open owner decisions with a security side

1. May one finance person both approve and settle a refund? (Currently yes; SF-27.)
2. May admins suspend other staff? (Currently only super admins can suspend, reactivate, or
   change the role of staff.)
3. Should suppliers get their own login? (Currently no; out of scope. It would add a new
   class of user and a new authorisation boundary, and would need its own review.)
4. Is the simulator acceptable on a staging system that other people can reach? (Currently
   allowed by configuration.)
5. Should the audit table be owned by a separate database role before staging? (SF-42.)
6. Is a penetration test wanted before any exposure beyond the allow-listed staging?

## Position

For a system that has only run on developers' machines and in CI: no known open critical or
high finding, and broad automated coverage of authentication, authorisation and the booking
and payment logic. For anything beyond that, the position is **unknown**, because the
conditions under which it would be exposed have not existed yet. The product is not approved
for production (RELEASE_REPORT.md).
