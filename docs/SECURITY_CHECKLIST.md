# Security Checklist

Oriented to OWASP ASVS 4.0 chapters. A box is ticked only with evidence: a test name and a
run recorded in TEST_REPORT.md, or a reviewed file reference. **Nothing is ticked yet — no
application code has been reviewed or tested.**

## V1 Architecture and threat modelling

| Done | Control | Evidence |
|---|---|---|
| [ ] | Threat model exists and is current | |
| [ ] | All external integrations sit behind interfaces with production-safe defaults | |
| [ ] | Development drivers cannot load in production | |

## V2 Authentication

| Done | Control | Evidence |
|---|---|---|
| [ ] | Passwords hashed with Argon2id at the documented parameters | |
| [ ] | Password length 10–128; common passwords rejected | |
| [ ] | Login, register, reset and OTP requests do not reveal whether an account exists | |
| [ ] | Throttling and lockout on all authentication endpoints | |
| [ ] | One-time codes hashed, expiring, attempt-limited, resend-limited | |
| [ ] | Password-reset tokens single-use, hashed, expiring; sessions revoked on reset | |
| [ ] | Google ID token: signature, issuer, audience, expiry, verified email | |
| [ ] | TOTP required for every staff role before any admin route | |
| [ ] | MFA secret encrypted at rest; recovery codes hashed and single-use | |

## V3 Session management

| Done | Control | Evidence |
|---|---|---|
| [ ] | Access token lifetime 15 minutes; verified on every request | |
| [ ] | Refresh token rotated on every use; stored hashed | |
| [ ] | Reuse of a rotated refresh token revokes the session | |
| [ ] | Cookie flags: httpOnly, Secure (non-local), SameSite=Strict, scoped path | |
| [ ] | Logout and "revoke session" take effect immediately | |
| [ ] | Password change and reset revoke other sessions | |

## V4 Access control

| Done | Control | Evidence |
|---|---|---|
| [ ] | Deny by default: a route without a permission or explicit public marker is refused | |
| [ ] | Customers cannot read or modify other customers' bookings, payments, documents, notifications | |
| [ ] | Customers cannot reach any admin route | |
| [ ] | Each staff role is limited to its permissions (matrix test) | |
| [ ] | Role and status cannot be set through general update endpoints | |
| [ ] | Identifiers are not sequential or guessable | |

## V5 Validation, sanitisation, encoding

| Done | Control | Evidence |
|---|---|---|
| [ ] | Global validation with whitelist and unknown-property rejection | |
| [ ] | No string-built SQL | |
| [ ] | No unsanitised user HTML rendered | |
| [ ] | CSV exports guard against formula injection | |
| [ ] | No user-supplied URL is fetched by the server | |

## V7 Errors and logging

| Done | Control | Evidence |
|---|---|---|
| [ ] | Error responses carry no stack traces or internals | |
| [ ] | Logs redact authorisation headers, cookies, passwords, tokens, codes | |
| [ ] | Administrative and financial actions are written to the audit log | |
| [ ] | Audit log cannot be edited through the application | |

## V8 Data protection

| Done | Control | Evidence |
|---|---|---|
| [ ] | Identity documents stored privately and served only to the owner or permitted staff | |
| [ ] | Sensitive responses are not cached | |
| [ ] | Account deletion anonymises personal data while keeping financial records | |
| [ ] | Retention periods for documents are configurable and documented | |

## V9 Communications

| Done | Control | Evidence |
|---|---|---|
| [ ] | HTTPS enforced on staging; HSTS set | |
| [ ] | Outbound provider calls use TLS with certificate verification | |

## V10 Malicious code and dependencies

| Done | Control | Evidence |
|---|---|---|
| [ ] | Lockfile committed; dependency audit runs in CI with no critical or high findings | |
| [ ] | No secrets in the repository (history scanned) | |

## V11 Business logic

| Done | Control | Evidence |
|---|---|---|
| [ ] | Overlapping bookings of one vehicle are impossible under concurrency | |
| [ ] | Prices are recomputed on the server at confirmation | |
| [ ] | Promo usage limits hold under concurrency | |
| [ ] | Booking state transitions are restricted to the defined machine | |
| [ ] | Idempotency keys prevent duplicate bookings and payments | |
| [ ] | Limit on concurrent holds per customer | |

## V12 Files

| Done | Control | Evidence |
|---|---|---|
| [ ] | Type decided by content, allow-list enforced, size limited | |
| [ ] | Storage keys are server-generated; no path traversal | |
| [ ] | Uploaded files are served with `nosniff` and safe disposition | |

## V13 API

| Done | Control | Evidence |
|---|---|---|
| [ ] | Rate limits on public and authentication endpoints | |
| [ ] | Pagination limits enforced | |
| [ ] | CSRF: Origin checked on cookie-authenticated endpoints | |
| [ ] | API documentation not publicly exposed outside development | |

## V14 Configuration

| Done | Control | Evidence |
|---|---|---|
| [ ] | Security headers: CSP, HSTS, nosniff, referrer policy, frame-ancestors | |
| [ ] | Startup refuses weak or missing secrets outside development | |
| [ ] | Containers run as non-root | |
| [ ] | Database not reachable from outside the application network | |

## Payments

| Done | Control | Evidence |
|---|---|---|
| [ ] | No card number or CVV is ever received or stored | |
| [ ] | Gateway request is signed; signature format verified against the gateway's sandbox | |
| [ ] | Payment marked successful only after server-side validation with matching amount | |
| [ ] | Duplicate and replayed callbacks are harmless | |
| [ ] | Refunds capped at the captured amount and permission-gated | |

## Operations

| Done | Control | Evidence |
|---|---|---|
| [ ] | Backup taken and restored successfully | |
| [ ] | Staging access restricted; synthetic data only | |
