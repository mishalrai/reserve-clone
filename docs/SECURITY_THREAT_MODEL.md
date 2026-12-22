# Security Threat Model

First written before any code existed; revised on 2026-12-22 against the code at commit
`fe97c60`. The "State" column says what exists now:

- **Tested** — the mitigation is in the code and an automated test exercises it
  (SECURITY_CHECKLIST.md names the test).
- **In code** — the mitigation is in the code but no test is aimed at it.
- **Written, never run** — it exists only as infrastructure configuration that has not run.
- **Not done** — no mitigation exists.

No part of this model has been checked by a penetration test or on a deployed system.

## Assets

| Asset | Why it matters |
|---|---|
| Customer accounts and sessions | Account takeover leads to fraudulent bookings and data exposure |
| Personal data: names, emails, phone numbers, pickup points | Privacy; legal exposure |
| Identity documents (licence, ID, passport) and vehicle paperwork | Highest-sensitivity data held |
| Bookings and vehicle availability | Integrity is the product; double bookings cost money and trust |
| Prices, promo codes, settings | Tampering means selling below cost |
| Payment and refund records | Financial loss; reconciliation depends on them |
| Staff accounts and the admin dashboard | Control of everything above |
| Secrets: JWT key, data encryption key, gateway signing key, provider and storage credentials | Compromise defeats other controls |
| Audit log | Needed to detect and investigate abuse |
| Logs and backups | Copies of personal data outside the database |

## Actors

| Actor | Capability |
|---|---|
| Anonymous visitor | Public search and content; auth endpoints |
| Customer | Own profile, documents, bookings, payments, notifications |
| Staff (five roles) | Admin routes, limited by permission |
| Payment gateway | Redirects the customer back; answers validation calls |
| Attacker, unauthenticated | Scripts against public and auth endpoints |
| Attacker, authenticated customer | Tries to reach other customers' data or staff functions |
| Attacker holding a stolen session token | Acts as the victim until the session ends |
| Malicious or careless insider | Valid staff account used beyond its purpose |
| Compromised dependency or leaked secret | Code execution or forged tokens |

## Trust boundaries

1. Internet → reverse proxy (staging design) → web app and API.
2. Web app → API: only `/api/v1/*` is forwarded. The API trusts nothing from the browser
   except a valid token; it trusts exactly one proxy hop for the client address.
3. API → PostgreSQL.
4. API → file storage (local disk or an S3-compatible bucket).
5. API → external providers (ConnectIPS, Google, SMTP, SMS).
6. Customer browser ↔ payment gateway (outside our control; the return is untrusted input).
7. CI → repository; a future deploy workflow → staging host.
8. Operators → backups and logs.

## Threats and mitigations

S = spoofing, T = tampering, R = repudiation, I = information disclosure, D = denial of
service, E = elevation of privilege.

### Authentication

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| A1 | Credential stuffing and brute force | S | Per-address rate limits; lock from 5 failures with doubling back-off, counted atomically; Argon2id | Tested |
| A2 | Account enumeration through register, login, reset, code request, lock state | I | Identical responses; dummy hash; password hashed before the code check at verification | Tested, except the timing parts, which are in code only (SF-13) |
| A3 | Stolen refresh token replayed | S | Rotation on every use; reuse ends the session; httpOnly, SameSite=Strict, path-scoped cookie; Origin check | Tested |
| A4 | Access token stolen by script injection | S/I | Token in memory only, 15 minutes; CSP; no user HTML rendered | Tested (token not readable from storage); the CSP still allows inline scripts |
| A5 | One-time code guessed | S | Six digits, keyed hash, 10 minutes, 5 guesses per code, 15 wrong guesses a day per identifier, resend cool-down | Tested |
| A6 | Password-reset or invitation token leaked or reused | S | Single use, hashed, short-lived, in the URL fragment; sessions end; invitations die on any change in the account's standing | Tested; the "invitation after the account is set up" case has no test of its own (SF-45) |
| A7 | Forged or mis-audienced Google ID token | S | Library verification of signature, issuer, audience, expiry; verified email required | In code; tests use a stub verifier |
| A8 | Session fixation; an old session surviving a change of account or role | S | Sessions issued only after authentication; sign-in ends the session the browser carried; role change, suspension and second-factor reset end the target's sessions | Tested |
| A9 | Staff account takeover | S/E | Mandatory TOTP with its own lock and replay protection; recovery codes hashed and single use; second-factor state is per session | Tested |
| A10 | Pre-registration takeover: a password planted on an address before its owner verifies it | S | Verification needs the code and the registration password; code or Google sign-in on an unverified account clears password and sessions | Tested |
| A11 | Stolen session used to take over the account (set a password, add a sign-in phone) or destroy it | S/E | Step-up confirmation with the password or an emailed code; phone change ends other sessions and is announced | Tested |
| A12 | The daily code-guess cap used to deny code sign-in to a known address | D | None; the emailed reset link stays available | Accepted (SF-11) |

### Authorisation

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| Z1 | Customer reads or changes another customer's booking, document or payment | I/T | Queries filtered by the session's user id; 404 for others | Tested |
| Z2 | Customer calls admin routes | E | Deny-by-default guard; staff role, permission and second factor required | Tested for every admin route |
| Z3 | Staff role exceeds its remit | E | Per-route permissions; a price inside a record needs the pricing permission too | Tested by two route matrices; the vehicle rate case is by code inspection (SF-26) |
| Z4 | Role or status set through a request body | E/T | Whitelisting validation; role change only on a super-admin route | Tested |
| Z5 | Admin action denied later | R | Audit log with actor, role, target and IP; UPDATE and DELETE refused by a trigger | Tested; the table owner can remove the trigger (SF-42) |
| Z6 | One member of staff both makes and checks a money or identity decision | T/E | Two-person rules on refunds, cash, reconciliation, customer documents and vehicle documents | Tested. One person may approve and settle a refund (accepted, SF-27) |
| Z7 | A demoted or suspended administrator finishes a request already in flight; the last super admin is removed | E/D | The actor is re-read inside the transaction; the last active super admin is protected | Tested |
| Z8 | Staff read documents they have no business with | I | Identity documents need `verification.review`; vehicle paperwork needs `vehicles.view`; both need a verified second factor | Tested. Reads are not audited |

### Booking and pricing

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| B1 | Two customers book the same vehicle for overlapping times | T | Database exclusion constraint; per-vehicle advisory lock | Tested, including 8 simultaneous customers in the integration suite |
| B2 | Hold hoarding or unpaid bookings used to block the fleet | D | Six-minute holds; two open holds per customer; cap on unpaid open bookings counting holds; cash bookings nobody confirms are released | Tested |
| B3 | Client submits its own price or total | T | No price field is accepted; the server prices at hold time and re-totals at confirmation | Tested |
| B4 | Promo code overuse through parallel requests, or a promo changed on a confirmed booking | T | Redemption under a row lock; promo changes under the booking's row lock; database check on the usage count | Tested |
| B5 | Duplicate submission creates two bookings | T | Idempotency key unique per customer | Tested |
| B6 | Illegal state jump | T | One transition table; row lock on every change | Tested |
| B7 | Cancellation refund miscalculated in the customer's favour | T | Pure, unit-tested policy function using server time; surplus payments kept out of the paid figure | Tested |
| B8 | A withdrawn hot deal still bought | T | Deal status re-read under the vehicle lock; confirmation claims the deal only while active | Tested |
| B9 | Requests queueing for one vehicle exhaust the database pool and turn into errors | D | Pricing on the transaction's own connection; longer transaction limits; 503 with Retry-After | Tested with a two-connection pool, locally |

### Payments

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| P1 | Forged "success" return from the gateway | S/T | The return is ignored; the server validates with the gateway | Tested against the simulator |
| P2 | Paying less than the amount due | T | Amount from the booking; signed; the validated amount must match | Tested against the simulator |
| P3 | A transaction replayed against another booking or customer | T | Transaction id unique and looked up together with the customer's id | Tested against the simulator |
| P4 | Duplicate callbacks or simultaneous verification double-credit | T | Row locks in a fixed order; state check inside the transaction | Tested against the simulator |
| P5 | Unauthorised or excessive refund | T/E | Finance permission; two-person rule; capped in code and by a database check | Tested |
| P6 | The simulator reachable where real money is expected | S | Refused by configuration in production; its routes answer 404 unless switched on | In code (`config/env.ts`); no test loads a production configuration with the simulator on. It is allowed on staging by design |
| P7 | Signing key leaked | I | Key from a mounted file; never in the repository; key file patterns git-ignored and excluded from the build context | Written, never run |
| P8 | Money that was not owed is kept (second successful attempt, payment after cancellation) | T | Recorded as surplus with a mandatory full refund request | Tested against the simulator |
| P9 | A payment that failed at first but completed later is lost | T | Unsuccessful attempts re-checked for two hours; a later success is credited or refunded | Tested against the simulator |
| P10 | The real gateway behaves differently from the simulator | T | None until UAT credentials exist | Not done |

### Input, output, files

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| I1 | SQL injection | T/I | Prisma; raw SQL only as tagged templates; audit filters restricted to a safe character set | In code; one test on pattern characters |
| I2 | Stored or reflected XSS | T/I | React escaping; Markdown renderer that shows HTML as text; CSP | Tested for content pages |
| I3 | CSRF against cookie-authenticated endpoints | T | Bearer token for state changes; Origin check on refresh and logout; SameSite=Strict | Tested |
| I4 | SSRF | I | No request-supplied URL is fetched | In code |
| I5 | Malicious upload (wrong type, oversized, path traversal, parser abuse) | T/E/D | Type from content; allow-list; 5 MB; server-generated keys checked by pattern; signature pre-filter before the type detector | Tested |
| I6 | Private documents fetched by guessing ids | I | Served only to the owner or permitted staff; 404 otherwise | Tested. Access is not audited |
| I7 | CSV injection in exports | T | Formula-leading cells prefixed | Tested |
| I8 | Command injection | E | The application runs no shell commands | In code |
| I9 | Open redirect after sign-in | S | Target parsed and held to the same origin (customer) or to `/admin` after normalising (admin) | In code; checked by hand, no automated test of hostile values (SF-36, SF-48) |
| I10 | Personal data or secrets in logs | I | Bodies not logged; credential headers redacted; query allow-list; Referer and Location stripped | Tested |

### Platform

| # | Threat | Type | Mitigation | State |
|---|---|---|---|---|
| X1 | Secrets committed or logged | I | Git-ignored env and key files; start-up validation; log redaction | In code. The repository history has not been scanned with a secret scanner |
| X2 | Vulnerable dependency | E | Lockfile; audit in CI failing on high and critical; two overrides; one moderate advisory mitigated in code (SF-40, SF-41) | Tested in CI |
| X3 | Request floods on search and auth | D | Rate limits; pagination caps; 5 MB uploads | Tested for sign-in and newsletter. Counters are per process |
| X4 | Database reachable from outside | I/T | Internal network only; non-superuser application role | Written, never run |
| X5 | Data loss | D | Dumps with checksums and retention; restore drill | Run locally only. Uploaded files are not in the dump |
| X6 | Staging exposed with weak access | I | IP allow-list, basic auth on pages, `noindex` | Written, never run |
| X7 | Verbose errors leak internals | I | Global exception filter; only a request id is returned | Tested |
| X8 | A restored dump runs code as the database administrator | E | The drill restores and checks as a non-superuser role | Run locally (SF-35) |
| X9 | A compromised third-party CI action | E | Actions pinned to commit SHAs; read-only token; no secrets in CI | In code |
| X10 | API documentation exposed outside development | I | Served only when `NODE_ENV=development`; not forwarded by the web app; 404 at the proxy | Tested through the web origin on a local production build; the proxy rule has never run |

## Residual risks, stated plainly

- **Nothing has been attacked on purpose.** There has been no penetration test, no dynamic
  scan and no review by anyone other than the automated reviewer that produced
  SECURITY_FINDINGS.md.
- **Payments are verified against a simulator written by the same project.** P10 is open.
- **Email, SMS, Google and S3 integrations have never run** against a real provider.
- **The infrastructure controls have never run** (X4, X6, P7 and container hardening).
- The audit trigger can be removed by the table's owner, and the application role owns the
  tables in the compose design (SF-42).
- The daily code-guess cap can deny code sign-in to a known address for a day (SF-11).
- One finance person may approve and settle the same refund (SF-27).
- Rate-limit counters and the settings cache are per process; with several API instances the
  effective rate limit is multiplied and a setting change can lag by 2 seconds.
- The page CSP allows inline scripts.
- Reads of private documents are not audited, and there is no document retention schedule.
- Email and SMS providers will see message contents (booking details, one-time codes).
- The card gateway is not implemented, so its threats are not modelled.
- There is no monitoring or alerting; an attack in progress would be visible only in logs that
  nobody is shipping anywhere.
