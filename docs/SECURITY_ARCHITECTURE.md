# Security Architecture

References: OWASP ASVS 4.0 (level 2 target) and OWASP Top 10. Threats are analysed in
SECURITY_THREAT_MODEL.md; controls are tracked in SECURITY_CHECKLIST.md; findings in
SECURITY_FINDINGS.md; the current summary in SECURITY_REPORT.md.

This document describes the intended design. A control counts as in place only when its
checklist row has evidence.

## Identity

- Passwords: Argon2id (memory 19 MiB, iterations 2, parallelism 1 — OWASP baseline), minimum
  10 characters, checked against a short list of common passwords, maximum 128.
- Access token: JWT (HS256, 15 minutes, `sub`, `sid`, `role`). Verified on every
  request; the session row is checked so revocation is immediate.
- Refresh token: 256-bit random, stored as SHA-256 hash, rotated on each use, 30-day absolute
  lifetime. Presenting a rotated token revokes the session family.
- Cookie: `httpOnly`, `Secure` (production), `SameSite=Strict`, path limited to `/api/v1/auth`.
- One-time codes: 6 digits, stored hashed, 10-minute expiry, 5 attempts, resend cool-down.
- Password reset: single-use 256-bit token, stored hashed, 30-minute expiry; all sessions
  revoked on reset.
- Enumeration: registration, OTP request and reset request answer identically whether or not
  the account exists; login failure message is generic; timing is equalised with a dummy hash.
- Throttling: per-IP and per-identifier limits on all auth endpoints; lockout with backoff
  after repeated failures.
- MFA: TOTP (RFC 6238) with recovery codes; required for staff roles before any staff route.
- Google sign-in: ID token signature, issuer, audience and expiry verified server-side;
  email must be verified by Google.

## Authorisation

- Roles: SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER, SUPPORT_AGENT, CUSTOMER.
  Suppliers and drivers are records, not accounts.
- Permissions are declared per route with a decorator; a global guard denies any route that
  declares neither a permission nor an explicit `@Public()`.
- Sensitive permissions are separated: refunds and reconciliation (finance), role
  assignment and settings (super admin), booking operations (operations), read-mostly
  customer support (support agent).
- Ownership is enforced in queries, not after the fact: customer queries are filtered by the
  `userId` taken from the session, never from the request body or path.
- Admin routes live under their own prefix and require a staff role and a session that has
  passed MFA.
- Identifiers are random (cuid2); booking references are random.

## Input and output

- A global validation pipe with whitelist + forbid-unknown blocks mass assignment; DTOs are
  explicit per role.
- Prisma parameterises all queries; the few raw statements use tagged templates only.
- React escapes output; no `dangerouslySetInnerHTML` for user content. CMS pages are stored
  as Markdown and rendered through a sanitiser.
- Security headers via Helmet on the API and Next config on the web app: CSP, HSTS,
  `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors none.
- CSRF: state-changing API calls need the bearer token (not sent automatically by browsers).
  The cookie-authenticated endpoints (refresh, logout) additionally check `Origin`.
- SSRF: the server makes outbound calls only to configured hosts; no user-supplied URLs are
  fetched.

## Files

- Type decided by magic bytes, not by name or client MIME; allow-list (JPEG, PNG, WebP, PDF);
  size limits; server-generated keys; originals never executed or served inline from the app
  origin without `Content-Disposition` and `nosniff`.
- Identity documents are private: served only through an authorised endpoint (the owner, or
  staff with the permission). Vehicle and supplier images are public.

## Payments

- No card data touches the system.
- Amount and currency come from the booking on the server; the client cannot supply them.
- A payment is marked successful only after the server validates the transaction with the
  gateway and the validated amount equals the expected amount.
- Callbacks and verification are idempotent; a transaction id can settle one payment once.
- Refunds require a staff permission, are limited to the captured amount, and are audited.

## Data protection

- Secrets only from environment; `.env` files are git-ignored; startup validates
  configuration and refuses weak secrets in production.
- Logs are structured and redact authorisation headers, cookies, passwords, tokens and codes.
- Personal data kept to what booking needs; account deletion anonymises the user while
  retaining financial records; document retention is configurable.
- Audit log is append-only and records actor, action, target, IP and a redacted diff.

## Infrastructure

- Containers run as a non-root user with a read-only root filesystem where possible.
- Database reachable only from the application network; least-privilege application role.
- Backups: scheduled `pg_dump`, restoration tested by script.
- Dependency audit in CI; lockfile committed.
