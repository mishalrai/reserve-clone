# Security Architecture

References: OWASP ASVS 4.0 (level 2 as the target, not a claim of conformance) and the OWASP
Top 10. Threats are in SECURITY_THREAT_MODEL.md; evidence per control in
SECURITY_CHECKLIST.md; findings in SECURITY_FINDINGS.md; the summary in SECURITY_REPORT.md.

This document describes the controls as they are in the code at commit `fe97c60`
(2026-12-22). A control counts as demonstrated only where SECURITY_CHECKLIST.md names its
evidence. Nothing here has been tested by an independent party, on staging, or against real
providers.

## Identity

- **Passwords**: Argon2id (19 MiB, 2 iterations, 1 lane), 10 to 128 characters, refused if on
  a short list of common passwords, a single repeated character, or containing the person's
  name or email (`apps/api/src/auth/password.ts`).
- **Access token**: JWT, HS256, issuer `sawari`, 15 minutes by default
  (`ACCESS_TOKEN_TTL_SECONDS`), carrying only the user id and session id. On every request the
  guard reads the session row, so revocation, suspension and role changes take effect at once;
  the role is read from the database, not from the token.
- **Refresh token**: 256-bit random, stored as a SHA-256 hash, rotated on every use, 30 days
  by default. Presenting an already-rotated token ends the session, except within 10 seconds
  of the rotation, which is treated as two tabs racing and answered 409.
- **Cookie**: `sw_rt`, `httpOnly`, `SameSite=Strict`, path `/api/v1/auth`, `Secure` when
  `NODE_ENV` is `staging` or `production`.
- **Session replacement on sign-in**: a successful sign-in ends, on the server, whatever
  session the presented refresh cookie belonged to, even for a different account (SF-39).
  A failed sign-in leaves it alone.
- **One-time codes**: six digits, stored as a keyed hash (HMAC with the data key), 10 minutes,
  5 wrong guesses per code, at most 15 wrong guesses per identifier and purpose per day
  across all codes, 60-second resend cool-down.
- **Password reset**: single-use 256-bit token, hashed at rest, 30 minutes, carried in the URL
  fragment so it never reaches a server or proxy log (SF-33). All sessions end.
- **Email verification** needs both the emailed code and the password chosen at registration,
  so a password planted by someone else never survives onto a verified account (SF-01, SF-09).
- **Enumeration**: registration, code request, reset request and newsletter sign-up answer
  identically whether or not the address is known; a wrong password, an unknown account and a
  locked account give the same sign-in error; a dummy hash equalises timing.
- **Throttling and lockout**: 300 requests a minute per client by default; 10 a minute on
  routes that take a secret or send a message. From 5 consecutive failures the account locks
  for 1 minute, doubling per further failure up to 1 hour. Attempts are reserved in a single
  conditional UPDATE, so parallel guesses cannot slip past (SF-04, SF-10). The owner is
  emailed when the account locks.
- **Second factor**: TOTP (RFC 6238, SHA-1, 30-second step, one step of drift), required for
  every staff role before any route except the ones that set it up. The secret is encrypted at
  rest (AES-256-GCM); eight recovery codes are stored hashed and work once. Its failure
  counter and lock are separate from the password's (SF-02) and a code cannot be replayed
  (SF-06). Every session starts unverified, so a customer promoted to staff cannot use an old
  session (SF-03).
- **Google sign-in**: ID token verified with `google-auth-library` (signature, issuer,
  audience, expiry); the email must be verified by Google; a local account that never proved
  its address loses its password and sessions before it is linked. Tested with a stub
  verifier only; the real path has never run.
- **Staff invitations**: a new member of staff is created without a password and emailed a
  single-use link, valid 72 hours, token hashed at rest and carried in the URL fragment. It
  works only while the account's address is unverified. Accepting it, signing in, a password
  reset or change, suspension, a role change and a second-factor reset all cancel outstanding
  invitations (SF-43, SF-45).

## Step-up confirmation

Changing or setting a password, attaching a phone number, and deleting the account need fresh
proof in the same request, not just a live session (SF-21, SF-24): the account password, or
for an account without one a code just emailed by `POST /auth/step-up/request`. Wrong
passwords count towards the normal sign-in lock. A phone change also ends other sessions, is
written to the audit log and is announced by email; a deletion is announced to the original
address.

## Authorisation

- Roles: SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER, SUPPORT_AGENT, CUSTOMER.
  Suppliers and drivers are records, not accounts.
- Every route declares `@Public()`, `@Authenticated()` or `@Permissions(...)`. The global guard
  refuses a route that declares none. The role-to-permission table is
  `apps/api/src/rbac/permissions.ts` (23 permissions).
- Separation: role assignment, staff creation, second-factor reset and settings are super
  admin only; refund decisions and reconciliation are finance (and admin); booking operations
  and fleet are operations (and admin); the support agent is read-only. A price inside a
  structural record (a vehicle's rate or discount, a location's pickup charge, a category's
  daily rate) needs `pricing.manage` in addition to the permission for the record (SF-26).
- Staff accounts are managed only by those who hold `users.roles`: an admin can suspend
  customers but not staff. Nobody changes their own role or suspends themselves, and the last
  active super admin cannot be demoted or suspended. Every such change re-reads the actor
  inside the transaction and ends the target's sessions.
- Ownership is part of the query: customer queries are filtered by the user id from the
  session, never from the request. Another customer's booking, payment or file answers 404.
- Identifiers are Prisma `cuid()` values: not sequential, but not designed to be secret.
  Access never depends on an id being unguessable. Booking references are 10 random characters.

## Two-person rules

Checked in the same statement that writes, so they hold under concurrency. A breach answers
403 `SEPARATION_OF_DUTIES`.

| Action | Who may not do it |
|---|---|
| Approve, decline or settle a refund | Whoever requested it; the booking's own customer |
| Record cash on a booking | The booking's own customer |
| Reconcile a payment | Whoever recorded the cash; the payer |
| Review a customer's identity document | Its owner |
| Approve a vehicle document | Whoever uploaded it (they may reject it, which only withdraws their upload) |

Approving and settling a refund may be the same person. That is a deliberate limit of the
rule (SF-27) and an open owner decision.

## Input and output

- A global validation pipe with whitelist and forbid-unknown blocks mass assignment; DTOs are
  explicit per route. Update DTOs in the fleet controllers distinguish "left out", "set" and
  "cleared with null"; some catalogue, promotion and content update DTOs still let `null`
  through to the database for a required column, which is answered as a 500 (known gap, not a
  data exposure).
- All database access is through Prisma; the raw statements are tagged templates with bound
  parameters.
- React escapes output. Content pages are stored as Markdown text and rendered by the web
  app's own renderer (`apps/web/src/lib/markdown.tsx`), which shows HTML as text.
- Headers: Helmet on the API with `default-src 'none'; frame-ancestors 'none'`; the web app
  sets CSP, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and in a production build HSTS and
  `upgrade-insecure-requests`. The page CSP allows inline scripts and styles (`'unsafe-inline'`),
  which Next.js needs without nonces; `'unsafe-eval'` and websockets are allowed only outside
  a production build. `form-action` is limited to the site and the configured gateway origins.
- CSRF: state-changing calls need the bearer token, which a browser does not send by itself.
  The two cookie-authenticated routes (refresh, logout) refuse a request whose `Origin` is not
  the web origin, and the cookie is `SameSite=Strict`.
- SSRF: the server calls only configured hosts (ConnectIPS, SMTP, the SMS gateway, the S3
  endpoint, Google's key endpoint). No URL from a request is fetched.
- The web app's post-sign-in redirect target is parsed as a URL and held to the same origin;
  the admin one is normalised first and held to `/admin` (SF-36, SF-48).

## Files

- Type decided from the file's bytes; allow-list of JPEG, PNG, WebP and PDF (images only for
  photos and logos); 5 MB; one file per request, held in memory.
- Only a buffer that begins with one of those four signatures is handed to the type detector.
  This keeps a known hang in `file-type` 16 out of reach (SF-40, mitigated, package not
  upgraded).
- Storage keys are generated by the server (`purpose/<32 hex>.<ext>`) and checked against that
  shape before any read or write; the original file name is never used.
- **Drivers**: local disk (`STORAGE_DRIVER=local`, files written with mode 0600) and any
  S3-compatible store (`STORAGE_DRIVER=s3`: objects private, server-side encryption header
  AES256 by default, endpoint must be https outside development). The S3 driver has been
  tested only with the SDK mocked.
- Downloads always go through the API, whichever driver is used. Vehicle photos, logos and
  package images are public. An identity document is served to its owner or to staff with
  `verification.review` whose session has passed the second factor. Vehicle paperwork is
  served only to staff who currently hold `vehicles.view`; having uploaded it gives no lasting
  right. Everyone else gets 404. Responses carry `nosniff` and `Content-Security-Policy:
  default-src 'none'; sandbox`; PDFs are sent as attachments; private files are `no-store`.
- Reading a private file is not itself recorded in the audit log.

## Payments

- No card data touches the system; card payment is not offered.
- Amount and currency come from the booking on the server. The request to start a payment
  carries only the booking id.
- The gateway request is signed with RSA-SHA256. What the browser brings back from the gateway
  is ignored: the server asks the gateway's validation service.
- **Only a confirmed success is final.** A payment becomes SUCCEEDED only when the gateway
  says SUCCESS and the amount it reports equals the amount requested; a different amount
  marks the attempt failed and writes an audit entry. "Failed", "cancelled" and "expired" are
  not final: those attempts are asked about again for two hours, and a later success is still
  applied.
- **Surplus is refunded, never absorbed.** A success is credited only up to what is still due
  on a booking that is waiting for payment. Anything else (a second attempt that also
  succeeded, money arriving after cancellation or expiry) is recorded as a surplus refund
  request for the full amount, kept out of the booking's paid figure, and cannot be declined
  by staff (SF-17).
- Settlement locks the booking row, then the payment row, in that order everywhere, so
  repeated and simultaneous verifications apply once. A transaction id is unique. At most five
  attempts per booking, one open at a time (SF-18, SF-19).
- A booking whose payment is still open at the gateway is not expired by the timer.
- Refunds need `refunds.decide`, are capped by what was paid (in code and by a database
  check), follow the two-person rule, and are audited. Settling a refund records a manual
  transfer reference; the system does not move money.
- The simulator verifies signatures and answers validation calls like the gateway. Its routes
  answer 404 unless `PAYMENT_SIMULATOR=true`, and the configuration refuses that setting when
  `NODE_ENV=production`. It is permitted on staging.
- All of this is verified against the simulator only. The real gateway has never been called.

## Data protection

- Secrets come only from the environment. `.env` files, `*.pem`, `*.pfx` and `*.p12` are
  git-ignored. Start-up validation (`apps/api/src/config/env.ts`) refuses secrets shorter than
  32 characters in every environment, a non-https web origin on staging and production, and,
  in production, the payment simulator, the log email and SMS drivers, a disabled rate limiter
  and request-body logging. It does not check that a secret is random.
- One-time codes and reset or invitation links in the delivery log are encrypted at rest when
  a real provider is configured and erased after sending or final failure; only the class of a
  provider error is stored (SF-08). With the log driver they stay readable, which is why that
  driver is refused in production.
- **Logs** are structured JSON with a request id. Request bodies are not logged by default.
  Authorization and cookie headers are replaced with "[redacted]"; only a short list of
  headers is logged at all; query values are kept only for an allow-list of harmless
  parameters; Referer and Location are logged without their query string or fragment; any
  field whose name looks like a secret is redacted at any depth (SF-44, SF-46).
- Account deletion anonymises the user in place, deletes their documents and files, ends
  sessions and keeps bookings and payments as financial records. It is refused while a booking
  or refund is open.
- **Audit log**: actor, role, action, target, IP and a small metadata object for
  administrative, financial and security actions, written in the same transaction as the
  change where possible. A database trigger refuses UPDATE and DELETE on the table. The
  table's owner can still drop the trigger or truncate (SF-42).
- Document retention periods are not implemented: nothing deletes old identity documents.

## Infrastructure

Written into `infra/` and validated as configuration; **none of it has run** (no Docker daemon
was available).

- Containers run as a non-root user with read-only root filesystems, no new privileges and
  dropped capabilities.
- The database has no published port; the application uses its own non-superuser role. In the
  compose file that role owns the tables.
- The reverse proxy applies an IP allow-list to everything, basic auth to pages, answers 404
  for `/api/docs*`, and adds `noindex`.
- Backups: `pg_dump` with a checksum and retention; a restore drill that restores and checks
  the copy as a non-superuser role (SF-35). Run locally only.
- CI: lockfile-frozen install, dependency audit failing on high and critical, third-party
  actions pinned to commit SHAs, read-only token, no secrets.
