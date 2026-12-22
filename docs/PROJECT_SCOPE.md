# Project Scope

## Goal

An independently implemented vehicle-booking website for Nepal, working name **Sawari**,
reproducing the customer-facing features and booking workflows observed on the reference
(see `reference-analysis/`), with the backend and internal admin dashboard needed to operate
it. Deployment target: **staging only**.

## In scope

1. **Customer website** — home, search (one-way, round trip, self-drive, vehicle-based tour
   package, hourly), results with filters and sorts, vehicle information, hot deals, timed
   hold, checkout, payment, registration and sign-in, profile, identity documents, booking
   history and detail, cancellation, notifications, promo codes, newsletter, content pages.
2. **Booking backend** — REST API, availability, holds with expiry, pricing engine, booking
   state machine, cancellation and refund rules, payments, notifications, concurrency
   protection, audit trail.
3. **Internal admin dashboard** — staff sign-in with MFA, role-based permissions, customers
   and verification review, suppliers, drivers, vehicles (create, edit, deactivate, images,
   pricing, availability blocks), vehicle categories, locations and routes, tour packages,
   hourly plans, hot deals, bookings (approve, reject, status, driver assignment,
   cancellation), payments and reconciliation, refunds, promotions, reports, content,
   audit log, settings.
4. **Integrations behind interfaces** — ConnectIPS, Google sign-in, email, SMS, object
   storage.
5. **Security, automated tests, CI, staging deployment artefacts, documentation.**

## Out of scope

- Native Android and iOS apps; a driver app; a merchant or supplier portal.
  Suppliers and drivers are records managed by staff; they have no logins.
- Features the reference does not have: shared vehicle booking, seat selection, reviews and
  ratings, support tickets.
- Multi-city trips: the reference shows "Coming Soon"; we show the same kind of contact prompt.
- Per-person tour packages: the reference's form could not be exercised (see
  REFERENCE_GAPS.md G-1). Awaiting an owner decision.
- Card acquiring through a bank gateway: interface and configuration only.
- The reference's branding, artwork, text and data. Layout patterns and flows are
  reproduced; name, logo, copy, images and seed data are our own.
- Production deployment.

Scope is not expanded without a note in TECHNICAL_DECISIONS.md and the owner's approval.

## Constraints

- No production deployment, production service purchase, DNS change, real payment
  credentials or real customer data without the owner's explicit approval.
- Staging uses synthetic data and must not be open to unrestricted public access.
- External credentials (ConnectIPS UAT, Google OAuth client, SMTP, SMS, object storage,
  staging host) are not available yet. Each is a documented blocker, not a silent gap.
- Local environment: Node 24, pnpm 12, PostgreSQL 16. Docker and Redis are not running
  locally; container images are authored but must be verified where Docker is available.

## Definition of done

The gates in RELEASE_CHECKLIST.md. A requirement is **Verified** only when it has an
implementation, automated tests that were run and passed, and that evidence is recorded in
IMPLEMENTATION_BACKLOG.md. "Implemented" is not "Verified".
