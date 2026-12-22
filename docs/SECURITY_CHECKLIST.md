# Security Checklist

Oriented to OWASP ASVS 4.0 chapters. Revised 2026-12-22 against commit `fe97c60`.

**A box is ticked only when the Evidence column names an automated test that exercises the
control, or a finding whose fix has such a test.** The tests named here ran and passed in
GitHub CI run 51028902223 at `fe97c60` (API unit and integration suites, Playwright suite in
development mode) unless the row says "local only". Integration tests are in `apps/api/test/`,
unit tests in `apps/api/src/`, browser tests in `e2e/tests/`.

An unticked box does not mean the control is absent. It means it has not been demonstrated;
the Evidence column says what exists and what is missing. A ticked box means "demonstrated by
that test in a test environment", not "demonstrated on staging": there is no staging.

Two ticked rows are about a file rather than behaviour and are evidenced by that file, not by
a test: "Threat model exists" and "Third-party CI actions are pinned".

Totals: 57 ticked, 22 not ticked, out of 79. Several rows were added in this revision for
controls built since the list was first written (step-up confirmation, invitations, two-person
rules, session replacement, surplus payments).

## V1 Architecture and threat modelling

| Done | Control | Evidence |
|---|---|---|
| [x] | Threat model exists and is current | SECURITY_THREAT_MODEL.md, revised 2026-12-22 against the code (a document, not a test) |
| [ ] | All external integrations sit behind interfaces with production-safe defaults | In code: `MessageDriver`, `ConnectIpsTransport`, `BlobStore`, `GoogleVerifier`. Missing: none of the real implementations (SMTP, SMS, ConnectIPS HTTP, S3, Google) has ever run; the default drivers are development ones that production merely refuses |
| [ ] | Development drivers cannot load in production | In code: `config/env.ts` refuses `PAYMENT_SIMULATOR`, the log email and SMS drivers, `RATE_LIMIT_DISABLED` and `LOG_REQUEST_BODIES` when `NODE_ENV=production`. Tested only for `LOG_REQUEST_BODIES` (`common/logging.spec.ts`). Missing: tests for the other four rules. Also: local-disk storage is not refused in production, and the simulator class is still constructed (its routes answer 404) |

## V2 Authentication

| Done | Control | Evidence |
|---|---|---|
| [x] | Passwords hashed with Argon2id at the documented parameters | `auth/password.spec.ts` |
| [x] | Password length 10–128; common passwords rejected | `auth/password.spec.ts`; `auth.int-spec.ts` |
| [x] | Login, register, reset and code requests do not reveal whether an account exists | `auth.int-spec.ts` ("answers identically…", "rejects a wrong password and an unknown account with the same response", "sends nothing for an unknown identifier…"); `e2e auth.spec.ts`, `negative.spec.ts`; SF-07. The timing equalisation (SF-13) is by code inspection only |
| [x] | Throttling and lockout on authentication endpoints | `auth.int-spec.ts` ("locks the account after repeated failures…", "throttles repeated sign-in attempts…", "caps simultaneous password guesses…"); SF-04, SF-10, SF-12 |
| [x] | One-time codes hashed, expiring, attempt-limited, resend-limited | `auth.int-spec.ts` ("kills a verification code after five wrong guesses", "does not resend a code within the cool-down", "asking for new codes does not buy more guesses"); SF-05, SF-11 |
| [x] | Password-reset tokens single-use, hashed, expiring; sessions revoked on reset | `auth.int-spec.ts` ("resets by emailed single-use link and ends all sessions", "rejects an expired reset token"); `e2e auth.spec.ts`; SF-33 |
| [ ] | Google ID token: signature, issuer, audience, expiry, verified email | In code (`auth/google.verifier.ts`). `auth.int-spec.ts` replaces the verifier with a stub, so only our handling of its answer is tested. Missing: a run against Google with a real client id |
| [x] | TOTP required for every staff role before any admin route | `admin.int-spec.ts` ("a staff session without its second factor is refused everywhere"); `manage-authz.int-spec.ts`; `e2e admin/sign-in.spec.ts` |
| [x] | Second-factor secret encrypted at rest; recovery codes hashed and single-use; no replay; separate lock | `auth.int-spec.ts` ("enrols a new staff member and issues single-use recovery codes", "an authenticator code cannot be used twice", "signing in again with the password does not reset the second-factor lock"); `e2e admin/sign-in.spec.ts`; SF-02, SF-06. Encryption at rest is in code (`common/crypto.ts`); no test reads the stored column |
| [x] | A password set before the address was verified never survives verification | `auth.int-spec.ts` ("a password planted before verification…", "re-registering after the owner verified changes nothing"); SF-01, SF-09 |
| [x] | Credential changes and account deletion need step-up confirmation | `auth.int-spec.ts` ("a passwordless account needs an emailed code to set its first password"); `users.int-spec.ts` ("needs the password, and a stolen session alone cannot…", "an account without a password confirms with an emailed code"); SF-21, SF-24 |
| [x] | Staff invitations are single-use, expiring, hashed and cancelled when the account's standing changes | `manage-users.int-spec.ts` ("refuses unknown, expired and superseded tokens…", "two simultaneous acceptances…", "choosing a password through "forgot password" retires the invitation"); `e2e admin/invitations.spec.ts`; SF-43, SF-45. No test aims at an invitation used after the account was already set up |

## V3 Session management

| Done | Control | Evidence |
|---|---|---|
| [x] | Access token verified on every request; lifetime 15 minutes by default | `auth.int-spec.ts` ("rejects missing, malformed and wrongly signed access tokens"). The lifetime is configuration; no test waits for expiry |
| [x] | Refresh token rotated on every use; stored hashed | `auth.int-spec.ts` ("rotates the refresh token and revokes the session when an old one is replayed") |
| [x] | Reuse of a rotated refresh token revokes the session | same test; "treats two simultaneous refreshes as a race, not theft" |
| [ ] | Cookie flags: httpOnly, Secure (non-local), SameSite=Strict, scoped path | In code (`auth/auth.controller.ts`). `e2e auth.spec.ts` shows the token is not readable by script. Missing: a test that asserts each flag; `Secure` is only set on staging and production, which have never run |
| [x] | Logout and "revoke session" take effect immediately | `auth.int-spec.ts` ("logout ends the session", "lists own sessions and cannot revoke someone else's"); `e2e auth.spec.ts`, `admin/sign-in.spec.ts` |
| [x] | Password change and reset revoke other sessions | `auth.int-spec.ts` ("changes password only with the current one, and signs out other sessions") |
| [x] | A new sign-in ends the session the browser was carrying | `auth.int-spec.ts` ("signing in ends the session the browser was carrying, even for a different account"); `e2e session-safety.spec.ts` (c); SF-39 |
| [x] | Role change, suspension and second-factor reset end the target's sessions | `manage-users.int-spec.ts`; `auth.int-spec.ts` ("a customer promoted to staff cannot use a session opened as a customer"); SF-03 |
| [x] | A sign-out that could not be delivered cannot be silently undone; a stale tab does not act as another account | `e2e session-safety.spec.ts` (a), (b); SF-37, SF-38. Chromium only |

## V4 Access control

| Done | Control | Evidence |
|---|---|---|
| [x] | Deny by default: a route without an access rule is refused | `admin.int-spec.ts` and `manage-authz.int-spec.ts` each assert that every route the controllers declare carries a permission; the guard's refusal of an undeclared route is in code (`common/auth.guard.ts`) |
| [x] | Customers cannot read or modify other customers' bookings, payments, documents | `bookings.int-spec.ts` ("lists own bookings only…", "cannot be confirmed twice, and only by its owner"); `payments.int-spec.ts` ("customers cannot start, verify or see payments for someone else's booking"); `users.int-spec.ts` ("serves a private document to its owner and reviewing staff only"); `e2e negative.spec.ts`. Notifications have no such test |
| [x] | Customers cannot reach any admin route | `admin.int-spec.ts` ("every admin route refuses anonymous callers and customers"); `manage-authz.int-spec.ts`; `e2e admin/sign-in.spec.ts` |
| [x] | Each staff role is limited to its permissions (matrix test) | `admin.int-spec.ts` ("each staff role reaches only what its permissions allow"); `manage-authz.int-spec.ts`; `admin-gaps.int-spec.ts`; `e2e admin/roles.spec.ts` |
| [x] | Role and status cannot be set through general update endpoints | `auth.int-spec.ts` ("ignores attempts to set privileged fields"); `users.int-spec.ts` ("updates name and marketing preference, and nothing else"); `manage-users.int-spec.ts` ("validates the role and refuses anything else in the body"); `e2e admin/roles.spec.ts` |
| [ ] | Identifiers are not sequential or guessable | Ids are Prisma `cuid()` values: not sequential, but not designed to be unguessable, and no test examines them. Access control does not rely on them. Booking references are random (`common/crypto.ts`), untested |
| [x] | Two-person rules on refunds, cash, reconciliation and document review | `admin.int-spec.ts` ("nobody approves or settles their own refund, or handles money on their own booking", "…staff cannot review their own"); `admin-gaps.int-spec.ts` ("whoever uploaded a document cannot approve it…"); `e2e admin/refunds.spec.ts`, `admin/negative.spec.ts`, `admin/verification.spec.ts`; SF-27, SF-28, SF-30, SF-50 |
| [x] | The last super admin cannot be removed; nobody changes their own role | `manage-users.int-spec.ts` ("the last super admin cannot be demoted", "two super admins demoting each other at the same moment still leave one") |

## V5 Validation, sanitisation, encoding

| Done | Control | Evidence |
|---|---|---|
| [x] | Global validation with whitelist and unknown-property rejection | `manage-catalog.int-spec.ts`, `manage-promotions.int-spec.ts` ("refuses fields the caller may not set"); `content.int-spec.ts` ("validates the address and takes nothing else") |
| [ ] | No string-built SQL | By reading the code: every raw statement is a tagged template. One test covers audit filters that could act as patterns (`manage-platform.int-spec.ts`). Missing: a lint rule or test that forbids `$queryRawUnsafe` |
| [x] | No unsanitised user HTML rendered | `e2e admin/settings-promotions-content.spec.ts` ("…renders on the public site with HTML shown as text…"); `payments.int-spec.ts` ("the simulator page escapes what it prints…") |
| [x] | CSV exports guard against formula injection | `manage-platform.int-spec.ts` ("text that a spreadsheet would run as a formula is neutralised in every export"); `content.int-spec.ts` |
| [ ] | No user-supplied URL is fetched by the server | By reading the code only. Nothing to test until a feature takes a URL |
| [ ] | Redirect targets after sign-in stay on the site | In code (SF-36, SF-48). Checked by hand against hostile values; the browser tests cover only the normal return path |

## V7 Errors and logging

| Done | Control | Evidence |
|---|---|---|
| [x] | Error responses carry no stack traces or internals | `logging.int-spec.ts` ("a 500 answers with the request id and logs the error under the same id, without the request body") |
| [x] | Logs redact authorisation headers, cookies, passwords, tokens, codes | `common/logging.spec.ts`; `logging.int-spec.ts` ("writes one JSON line per request, without the bearer token, cookies or the password"); SF-44, SF-46 |
| [x] | Administrative and financial actions are written to the audit log | `manage-platform.int-spec.ts` (audit viewer); `hardening.int-spec.ts` ("a settings change and its audit entry commit together or not at all"); `e2e admin/journey.spec.ts` ("the audit log lists these actions"). Not every action has its own assertion |
| [x] | Audit log cannot be edited through the application | `hardening.int-spec.ts` ("the database refuses UPDATE and DELETE…"); `manage-platform.int-spec.ts` ("has no way to change or remove an entry"); SF-42. Limit: the table owner can drop the trigger, and TRUNCATE is not blocked |
| [ ] | Access to identity documents is audited | Missing: `storage/files.controller.ts` writes no audit entry when a private file is read. Only the review decision is audited |

## V8 Data protection

| Done | Control | Evidence |
|---|---|---|
| [x] | Identity documents stored privately and served only to the owner or permitted staff | `users.int-spec.ts`; `admin-gaps.int-spec.ts` ("customer identity files stay with their owner and the verification reviewers", "the file is served only to staff who may see vehicles") |
| [ ] | Sensitive responses are not cached | Private files and CSV exports send `no-store` (`users.int-spec.ts`, `admin-gaps.int-spec.ts`, `manage-platform.int-spec.ts`). Missing: ordinary JSON responses (bookings, profile, admin lists) set no `Cache-Control` header |
| [x] | Account deletion anonymises personal data while keeping financial records | `users.int-spec.ts` ("erases personal data, ends sessions and frees the email for re-registration"); `hardening.int-spec.ts` ("closing an account leaves its audit history in place"); SF-22, SF-23 |
| [ ] | Retention periods for documents are configurable and documented | Not implemented: nothing deletes old documents |
| [x] | One-time content in the delivery log is encrypted for real providers and erased after sending | `auth.int-spec.ts` ("stores one-time content encrypted for real providers and erases it after sending"); SF-08 |

## V9 Communications

| Done | Control | Evidence |
|---|---|---|
| [ ] | HTTPS enforced on staging; HSTS set | HSTS is sent by a production build of the web app (`e2e security-headers.spec.ts`, local only). Missing: staging does not exist; the proxy's TLS has never run |
| [ ] | Outbound provider calls use TLS with certificate verification | Node's defaults are not weakened anywhere in the code, and an S3 endpoint must be https outside development (`storage/storage.spec.ts`). Missing: no real outbound call has ever been made |

## V10 Malicious code and dependencies

| Done | Control | Evidence |
|---|---|---|
| [x] | Lockfile committed; dependency audit runs in CI with no critical or high findings | `.github/workflows/ci.yml`, run 51028902223: `pnpm audit --prod --audit-level high` passed; it reports one moderate advisory (`file-type`), mitigated in code (SF-40, `storage/storage.spec.ts`); SF-41 |
| [ ] | No secrets in the repository (history scanned) | `.env`, `*.pem`, `*.pfx`, `*.p12` are git-ignored. Missing: no secret scanner has been run over the history |
| [x] | Third-party CI actions are pinned | `.github/workflows/ci.yml`: every action is referenced by commit SHA (read in the file, not a test) |

## V11 Business logic

| Done | Control | Evidence |
|---|---|---|
| [x] | Overlapping bookings of one vehicle are impossible under concurrency | `bookings.int-spec.ts` ("lets exactly one of many simultaneous customers hold the vehicle", "the database itself refuses overlapping active allocations"); `e2e negative.spec.ts`; SF-49 |
| [x] | Prices are computed on the server; client prices are ignored | `bookings.int-spec.ts` ("ignores any price the client sends"); `payments.int-spec.ts` ("the amount cannot be set by the client"); `pricing/pricing.spec.ts` |
| [x] | Promo usage limits hold under concurrency | `bookings.int-spec.ts` ("a single-use code cannot be spent by two bookings confirming together"); SF-14 |
| [x] | Booking state transitions are restricted to the defined machine | `bookings/booking-rules.spec.ts`; `admin.int-spec.ts` |
| [x] | Idempotency keys prevent duplicate bookings and payments | `bookings.int-spec.ts` ("returns the same booking for a repeated request"); `payments.int-spec.ts` ("repeating the start request returns the same payment…"); `admin.int-spec.ts` ("cash is recorded once per key…"); `e2e negative.spec.ts`, `admin/negative.spec.ts`; SF-18 |
| [x] | Limit on concurrent holds and unpaid bookings per customer | `bookings.int-spec.ts` ("limits how many vehicles one customer can hold at once", "caps how many unpaid bookings one customer can keep open"); `admin.int-spec.ts` (SF-15); SF-20 |

## V12 Files

| Done | Control | Evidence |
|---|---|---|
| [x] | Type decided by content, allow-list enforced, size limited | `users.int-spec.ts` ("decides the type from the bytes…", "rejects missing files, oversized files…"); `storage/storage.spec.ts`; `e2e negative.spec.ts`; SF-40 |
| [x] | Storage keys are server-generated; no path traversal | `storage/storage.spec.ts` ("refuses any key the server would not have generated, before any request is made") |
| [x] | Uploaded files are served with `nosniff` and safe disposition | `users.int-spec.ts` ("PDFs are sent as downloads, never rendered inline") |
| [ ] | S3 driver stores objects privately and encrypted | `storage/storage.spec.ts` with the AWS SDK mocked. Missing: a run against a real bucket |

## V13 API

| Done | Control | Evidence |
|---|---|---|
| [x] | Rate limits on public and authentication endpoints | `auth.int-spec.ts` ("throttles repeated sign-in attempts from one address"); `content.int-spec.ts` ("is rate limited per address it is called from"). Counters are per process |
| [ ] | Pagination limits enforced | In code (`common/pagination.ts`: page size 1–100). Missing: a test that asks for more than 100 |
| [x] | CSRF: Origin checked on cookie-authenticated endpoints | `auth.int-spec.ts` ("refuses refresh without a cookie, with a forged cookie, or from another origin"); `e2e security-headers.spec.ts` |
| [x] | API documentation not publicly exposed outside development | `e2e security-headers.spec.ts` ("production build: API documentation is not reachable through the web origin"), local only; SF-34, SF-47. The API's own `NODE_ENV` check is in code; the proxy rule has never run |

## V14 Configuration

| Done | Control | Evidence |
|---|---|---|
| [x] | Security headers: CSP, HSTS, nosniff, referrer policy, frame-ancestors | `e2e security-headers.spec.ts`: headers on pages and on API responses in CI; the production-build policy (no `unsafe-eval`, HSTS) local only. The page CSP allows `'unsafe-inline'` |
| [ ] | Start-up refuses weak or missing secrets outside development | In code: secrets under 32 characters are refused in every environment (`config/env.ts`). Missing: a test; and nothing checks that a secret is random or differs between environments |
| [ ] | Containers run as non-root | Written in `infra/Dockerfile.api` and `Dockerfile.web`. Missing: no image has ever been built or run |
| [ ] | Database not reachable from outside the application network | Written in `infra/docker-compose.staging.yml`. Missing: never run |

## Payments

| Done | Control | Evidence |
|---|---|---|
| [x] | No card number or CVV is ever received or stored | `bookings.int-spec.ts` ("does not offer card until a gateway exists"); there is no field for card data in any DTO or table |
| [ ] | Gateway request is signed; signature format verified against the gateway's sandbox | Signature built and verified against locally generated keys (`payments/connectips.spec.ts`) and the simulator (`payments.int-spec.ts`). Missing: ConnectIPS UAT credentials; the real gateway has never been called |
| [x] | Payment marked successful only after server-side validation with matching amount (simulator) | `payments.int-spec.ts` ("pays in full: signed redirect, gateway approval, server-side verification…", "refuses a payment whose bank-confirmed amount differs", "a forged "success" return…"); `e2e negative.spec.ts` |
| [x] | Duplicate and replayed callbacks are harmless (simulator) | `payments.int-spec.ts` ("verifying the same payment many times, even at once, credits it once") |
| [x] | Money that was not owed is refunded in full, and a late success is not lost (simulator) | `payments.int-spec.ts` ("when two attempts both succeed…", "money that arrives after the booking was cancelled…", "a payment first reported as failed is still credited when the bank later confirms it"); SF-17 |
| [x] | Refunds capped at the captured amount and permission-gated | `admin.int-spec.ts` ("a staff cancellation refunds in full by default, or less, never more", "refunds are approved then settled, by staff with the finance permission, exactly once") |

## Operations

| Done | Control | Evidence |
|---|---|---|
| [ ] | Backup taken and restored successfully | Restore drill passed locally against `sawari_dev` as a non-superuser role (DEPLOYMENT_STATUS.md; SF-35). Missing: an automated test; a run in a container; a run on staging |
| [ ] | Staging access restricted; synthetic data only | Allow-list and basic auth written in `infra/Caddyfile`, validated with `caddy validate`. Missing: staging does not exist |
