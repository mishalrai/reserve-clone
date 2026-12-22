# API Specification

Derived from the controllers under `apps/api/src/**/*.controller.ts` at commit `fe97c60`
(2026-12-22). If this file and a controller disagree, the controller is right.

An OpenAPI document and Swagger UI are generated from the same controllers and served at
`/api/docs` **only when `NODE_ENV=development`** (`apps/api/src/main.ts`). They are not served
on staging or production, and the web app does not proxy that path.

## General rules

**Base path.** Every route is under `/api/v1`. Browsers reach it through the web origin, which
forwards `/api/v1/*` and nothing else (`apps/web/next.config.ts`).

**Access.** Each route declares one rule; a route with none is refused with 403
(`apps/api/src/common/auth.guard.ts`).

| Rule in this document | Decorator | Meaning |
|---|---|---|
| public | `@Public()` | No sign-in |
| signed-in | `@Authenticated()` | A valid access token; the handler limits data to the caller's own |
| signed-in (no 2FA needed) | `@Authenticated({ allowWithoutMfa: true })` | As above, and staff may call it before their second factor is verified |
| a permission name | `@Permissions(...)` | Staff only; the caller's role must hold every permission listed |

The access token is a bearer token: `Authorization: Bearer <token>`. On every request the
session row is read, so a revoked session, a suspended account or a changed role takes effect
immediately. A staff account (any role other than `CUSTOMER`) is refused on every route except
the "no 2FA needed" ones until its session has passed the second factor: 403 `MFA_REQUIRED`.

Permissions and the roles that hold them are in `apps/api/src/rbac/permissions.ts`:

| Role | Permissions |
|---|---|
| SUPER_ADMIN | all 23 |
| ADMIN | all except `users.roles` and `settings.manage` |
| OPERATIONS_MANAGER | `dashboard.view`, `users.view`, `verification.review`, `suppliers.manage`, `drivers.manage`, `vehicles.view`, `vehicles.manage`, `catalog.manage`, `pricing.manage`, `bookings.view`, `bookings.manage`, `payments.view`, `payments.record`, `refunds.view`, `reports.view` |
| FINANCE_MANAGER | `dashboard.view`, `users.view`, `bookings.view`, `payments.view`, `payments.record`, `payments.reconcile`, `refunds.view`, `refunds.decide`, `promotions.manage`, `reports.view` |
| SUPPORT_AGENT | `dashboard.view`, `users.view`, `vehicles.view`, `bookings.view`, `payments.view`, `refunds.view` |
| CUSTOMER | none |

**Request bodies.** JSON unless marked multipart. Unknown fields are rejected with 400
(whitelist with `forbidNonWhitelisted`). Query strings are validated the same way. Dates are
ISO 8601 instants. Money is integer paisa. Phone numbers are E.164 (`+9779800000000`).
Identifiers in bodies and paths are at most 40 characters.

**Uploads.** `multipart/form-data` with one part named `file`, at most 5 MB. The type is
decided from the file's bytes: JPEG, PNG, WebP or PDF (images only where stated).

**Pagination.** List routes take `page` (from 1, default 1) and `pageSize` (1–100, default 20)
and answer `{ items, total, page, pageSize }`. Exceptions: the notification list adds `unread`;
vehicle search and the hot-deal list add their own summary fields; a few short lists (suppliers,
vehicle types, packages, hourly plans, sessions, a booking's payments) are plain arrays.

**Idempotency keys.** Three routes require the header `Idempotency-Key`, 8–80 characters from
`A-Z a-z 0-9 _ -`; without a valid one they answer 400.

| Route | Scope of the key | Repeating the request |
|---|---|---|
| `POST /bookings/holds` | per customer (unique on customer + key) | returns the booking created the first time |
| `POST /payments` | per customer | returns the same payment while it is still open; 409 `PAYMENT_CLOSED` once the attempt is closed; 409 `IDEMPOTENCY_MISMATCH` if the key was used for another booking. A new key supersedes the open attempt |
| `POST /admin/bookings/:id/cash` | per booking | records nothing further and returns the booking |

**Rate limits.** 300 requests a minute per client address by default; tighter limits are noted
per route. Over the limit: 429. Health routes are exempt. The limiter can be switched off with
`RATE_LIMIT_DISABLED=true`, which the API refuses to start with in production.

**Request ids.** Every response carries `X-Request-Id`. An inbound `X-Request-Id` of 8–64
characters from `A-Z a-z 0-9 . _ : -` is kept; anything else is replaced with a new UUID.

## Errors

Every error is JSON with `statusCode` and `message`. Errors the client is expected to act on
also carry a stable `code`.

```
{ "statusCode": 409, "code": "UNAVAILABLE", "message": "Vehicle is not available for the selected time" }
{ "statusCode": 400, "message": ["pickupAt must be a Date instance"], "error": "Bad Request" }   // validation
{ "statusCode": 500, "message": "Internal server error", "requestId": "…" }                      // unexpected
```

`requestId` appears in the body only for unexpected errors (500); it is the same value as the
`X-Request-Id` header and the id on the log line. No stack trace or internal detail is ever
returned.

| Status | When |
|---|---|
| 400 | Validation failed; a business rule on the input (message says which) |
| 401 | No token, bad token, expired or revoked session, account not active. Sign-in failures use the same generic message for a wrong password, an unknown account and a locked account |
| 403 | Signed in but not allowed; `MFA_REQUIRED`; `EMAIL_NOT_VERIFIED`; `STEP_UP_REQUIRED`; `SEPARATION_OF_DUTIES`; a cookie request from another origin |
| 404 | Not found. Also the answer when a customer asks for someone else's booking, payment or file |
| 409 | A conflict with current state; always carries a `code` when raised by the application |
| 429 | Rate limit; `LOCKED` (second-factor lock) |
| 503 | `BUSY` with `Retry-After: 2`: the database could not start or finish the transaction in time; nothing was done and the request can be repeated. Also `/health/ready` when the database is unreachable |

Codes raised by the error filter for database errors: `CONFLICT` (unique key), `IN_USE`
(referenced by other records), `UNAVAILABLE` (the allocation exclusion constraint), `BUSY`.

## Health

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/health/live` | public | `{ "status": "ok" }` |
| GET | `/health/ready` | public | `{ "status": "ok", "jobs": { "failed": n, "overdue": n } }`; 503 if the database cannot be reached |

## Authentication — `/auth`

"Sensitive" means limited to 10 requests a minute per client.

| Method | Path | Access | Request fields | Notes and errors |
|---|---|---|---|---|
| POST | `/auth/register` | public, sensitive | `fullName` (2–80), `email`, `password` (10–128), `marketingOptIn?` | 202 with the same message whether or not the address is registered. 400 for a weak password |
| POST | `/auth/verify-email` | public, sensitive | `email`, `code` (6 digits), `password` | Signs in. 400 `INVALID_CODE` |
| POST | `/auth/resend-verification` | public, sensitive | `email` | 202 always |
| POST | `/auth/login` | public, sensitive | `email`, `password` | 401 generic; 403 `EMAIL_NOT_VERIFIED` |
| POST | `/auth/otp/request` | public, sensitive | `identifier` (email or phone) | 202 always |
| POST | `/auth/otp/verify` | public, sensitive | `identifier`, `code` | Signs in. 400 `INVALID_CODE` |
| POST | `/auth/google` | public, sensitive | `idToken` | Signs in. 401 on a bad token or unverified Google email; 503 when no client id is configured |
| POST | `/auth/refresh` | public (refresh cookie), 60/min | none | `{ accessToken, expiresIn }` and a rotated cookie. 401 without a valid cookie (the cookie is cleared); 409 `REFRESH_RACE` when two tabs refresh within 10 s (retry); 403 from another origin. Replaying an older rotated token ends the session |
| POST | `/auth/logout` | public (refresh cookie) | none | 204; ends the session the cookie belongs to; 403 from another origin |
| POST | `/auth/password/forgot` | public, sensitive | `email` | 202 always. The emailed link carries the token in the URL fragment |
| POST | `/auth/password/reset` | public, sensitive | `token` (20–200), `password` | 204; ends every session. 400 for an invalid, used or expired link |
| POST | `/auth/invite/accept` | public, sensitive | `token`, `password` | 204; no session is started. 400 `INVITE_INVALID` |
| POST | `/auth/password/change` | signed-in, sensitive | `newPassword`, and `currentPassword` or `stepUpCode` | 204; other sessions end. 403 `STEP_UP_REQUIRED` |
| POST | `/auth/step-up/request` | signed-in, sensitive | none | 202; emails a confirmation code to an account that has no password |
| GET | `/auth/me` | signed-in (no 2FA needed) | | Profile, `role`, `permissions`, `hasPassword`, `mfaEnrolled`, `mfaVerified` |
| GET | `/auth/sessions` | signed-in | | Own sessions, the current one flagged |
| DELETE | `/auth/sessions/:id` | signed-in | | 204; 400 if it is not one of the caller's sessions |
| POST | `/auth/mfa/setup` | signed-in (no 2FA needed) | none | `{ secret, otpauthUri }`; 409 if already enabled |
| POST | `/auth/mfa/enable` | signed-in (no 2FA needed), sensitive | `code` | `{ recoveryCodes }` (eight, shown once); 400 on a wrong code |
| POST | `/auth/mfa/verify` | signed-in (no 2FA needed), sensitive | `code` (authenticator or recovery code) | 204; 401 wrong code; 429 `LOCKED` |

A successful sign-in (`verify-email`, `login`, `otp/verify`, `google`) answers
`{ accessToken, expiresIn, mfaRequired, mfaEnrolled }` and sets the refresh token as the cookie
`sw_rt` (`httpOnly`, `SameSite=Strict`, path `/api/v1/auth`, `Secure` on staging and
production). If the request carried another session's refresh cookie, that session is ended
on the server.

## Public catalogue, search, content, settings, files

| Method | Path | Access | Query or body | Notes |
|---|---|---|---|---|
| GET | `/locations` | public | `search?` (≤60), `exclude?`, `type?`, paging | Active locations; prefix match on the name, case-insensitive |
| GET | `/locations/:id` | public | | 404 for inactive and unknown |
| GET | `/vehicle-types` | public | | |
| GET | `/tour-packages/cities` | public | | Cities that have packages |
| GET | `/tour-packages` | public | `cityId?`, `popular?` | |
| GET | `/tour-packages/:idOrSlug` | public | | |
| GET | `/hourly/cities` | public | | |
| GET | `/hourly/plans` | public | `cityId` | |
| GET | `/hourly/classes` | public | `cityId` | Vehicle classes with plan prices in that city |
| GET | `/hot-deals` | public | `fromLocationId?`, `toLocationId?`, `date?`, `engine?` (comma-separated), `sort?`, paging | |
| GET | `/search/vehicles` | public | `service`, `pickupLocationId`, `pickupAt`, `destinationLocationId?`, `returnAt?`, `tourPackageId?`, `hourlyPlanId?`, `hotDealId?`, `vehicleTypeId?`, `engine?`, `sort?` (`price_asc` default, `price_desc`, `year_desc`, `year_asc`), paging | `{ summary, terms, total, items: [{ vehicle, price }], page, pageSize }`. Only active vehicles of active suppliers that are free for the period. 400 with `INVALID_REQUEST`, `TOO_SOON`, `TOO_FAR`, `ROUTE_NOT_SERVED` or `OUTSIDE_DEAL_WINDOW`; 404 for an unknown place, package, plan or deal |
| GET | `/content/pages/:slug` | public | | Published pages only; Markdown text |
| GET | `/content/faqs` | public | paging | Published FAQs in order |
| POST | `/newsletter` | public, 5/min | `email` | 202 with the same message whether or not the address was already subscribed |
| GET | `/settings/public` | public | | `holdMinutes`, `minLeadMinutes`, `maxAdvanceDays`, `advancePercent`, `supportPhone`, `supportEmail`, `fullPaymentRefundTiers`, `advanceRefundMinHours`; `Cache-Control: public, max-age=30` |
| GET | `/files/:id` | public route; private files need a token | | Public files (vehicle photos, logos, package images) are open. An identity document is served to its owner or to staff with `verification.review`; vehicle paperwork to staff with `vehicles.view`. Everyone else gets 404. PDFs are sent as downloads; `nosniff` and a sandboxing CSP are always set |

`pickupAt` and `returnAt` must fall on the hour or half hour, Kathmandu time.

## Bookings — `/bookings` (signed-in; own bookings only)

| Method | Path | Request fields | Notes and errors |
|---|---|---|---|
| POST | `/bookings/holds` | header `Idempotency-Key`; `service`, `vehicleId`, `pickupLocationId`, `pickupAt`, `destinationLocationId?`, `returnAt?`, `tourPackageId?`, `hourlyPlanId?`, `hotDealId?` | Creates a `HELD` booking with the price fixed on the server. 409 `UNAVAILABLE`, `TOO_MANY_HOLDS` (the customer already has two open holds), `TOO_MANY_UNPAID`; 404 if the vehicle cannot be offered for the request; the search validation errors above; 503 `BUSY` |
| GET | `/bookings` | `includeCancelled?`, paging | Abandoned holds are left out |
| GET | `/bookings/payment-methods` | | `{ methods }`: `CASH`, plus `CONNECT_IPS` when a gateway or the simulator is configured. `CARD` is never offered |
| GET | `/bookings/:id` | | 404 if not the caller's |
| POST | `/bookings/:id/promo` | `code` (3–30) | 400 `PROMO_INVALID`; 409 `NOT_HELD`, `HOLD_EXPIRED` |
| DELETE | `/bookings/:id/promo` | | Removes the code; same 409s |
| POST | `/bookings/:id/confirm` | `contactName`, `contactPhone`, `contactEmail`, `pickupPoint` (3–200), `dropoffPoint?`, `flightNumber?`, `notes?` (≤500), `passengers?` (1–60), `paymentMethod`, `paymentPlan?` (`FULL` default, `ADVANCE`), `marketingOptIn?` | Cash → `PENDING_CONFIRMATION`; online → `PENDING_PAYMENT` with 15 minutes to pay. 409 `PAYMENT_METHOD_UNAVAILABLE`, `NOT_HELD`, `HOLD_EXPIRED`, `LICENCE_REQUIRED` (self-drive without an approved, unexpired licence), `UNAVAILABLE` (deal withdrawn); 400 for more passengers than seats or a promo that no longer applies |
| GET | `/bookings/:id/cancellation-quote` | | `{ allowed, refundPaisa, refundPercent, hoursBeforePickup, rule }` |
| POST | `/bookings/:id/cancel` | `reason` (3–300) | 409 `NOT_CANCELLABLE` |

No price, total or amount is accepted from the client on any of these routes.

## Payments — `/payments` (signed-in; own payments only)

| Method | Path | Request fields | Notes and errors |
|---|---|---|---|
| POST | `/payments` | header `Idempotency-Key`; `bookingId` | `{ paymentId, txnId, amountPaisa, redirect: { url, method: "POST", fields } }`; the browser posts `fields` to `url`. 409 `PAYMENT_METHOD_UNAVAILABLE`, `NOT_PAYABLE`, `HOLD_EXPIRED`, `PAYMENT_CLOSED`, `IDEMPOTENCY_MISMATCH`, `TOO_MANY_ATTEMPTS` (five per booking); 404 |
| POST | `/payments/verify` | `txnId` | Asks the gateway and applies the answer once. `{ paymentId, status, bookingId, amountPaisa }`. What the browser was told by the gateway is never used |
| GET | `/payments/booking/:bookingId` | | Attempts for one of the caller's bookings, without gateway details |

Simulator (only answers when `PAYMENT_SIMULATOR=true`; otherwise 404; never in production):
`POST /simulator/connectipswebgw/loginpage` (the signed form; returns an HTML page) and
`POST /simulator/decide` (`txnId`, `outcome` = `SUCCESS` or `FAILED`; redirects to
`/payment/connectips/success` or `/failure` on the web origin with `TXNID`). Both are public
and excluded from the OpenAPI document.

## Profile — `/users/me` (signed-in)

| Method | Path | Request fields | Notes and errors |
|---|---|---|---|
| PATCH | `/users/me` | `fullName?`, `marketingOptIn?` | Nothing else can be changed here (email, role and status are not accepted) |
| POST | `/users/me/phone` | `phone` | 5/min. 202 always; a code is texted if the number can be used |
| POST | `/users/me/phone/verify` | `phone`, `code`, and `password` or `stepUpCode` | 10/min. 400 `INVALID_CODE`; 403 `STEP_UP_REQUIRED`; 409 if the number cannot be used. Other sessions end |
| GET | `/users/me/documents` | | |
| POST | `/users/me/documents` | multipart: `file`, `type` (`DRIVING_LICENSE`, `NATIONAL_ID`, `PASSPORT`), `number?`, `expiresOn?` | 10/min. 400 for a missing, oversized, wrong-type or expired document; 409 with five documents already waiting |
| DELETE | `/users/me/documents/:id` | | 204; 409 for an approved document |
| POST | `/users/me/delete` | `password` or `code` (from `/auth/step-up/request`) | 5/min. 204. 403 `STEP_UP_REQUIRED`; 409 `OPEN_BOOKINGS`, `OPEN_REFUNDS` |

## Notifications — `/notifications` (signed-in)

| Method | Path | Notes |
|---|---|---|
| GET | `/notifications` | `unread?`, paging → `{ items, total, unread, page, pageSize }` |
| POST | `/notifications/read-all` | `{ updated }` |
| POST | `/notifications/:id/read` | `{ updated }` |

## Admin — `/admin`

Every route below needs a staff session that has passed the second factor, and the permission
shown. Changes are written to the audit log.

### Dashboard, audit, settings, reports

| Method | Path | Permission | Request | Notes |
|---|---|---|---|---|
| GET | `/admin/dashboard` | `dashboard.view` | | Counts; `revenue` only with `reports.view`; `recentAudit` only with `audit.view` |
| GET | `/admin/audit-logs` | `audit.view` | `actorId?`, `action?` (prefix), `targetType?`, `targetId?`, `from?`, `to?`, paging | Read-only; there is no route that edits or deletes an entry |
| GET | `/admin/settings` | `settings.manage` | | Read fresh, never from the cache |
| PATCH | `/admin/settings` | `settings.manage` | any of `holdMinutes`, `minLeadMinutes`, `maxAdvanceDays`, `advancePercent`, `lumpSumMaxDays`, `roundTripIncludedDays`, `cashConfirmationRequired`, `maxUnpaidBookings`, `confirmationDeadlineHours`, `fullPaymentRefundTiers` (≤10 of `{ minHoursBefore, refundPercent }`), `advanceRefundMinHours`, `refundTransactionFeePaisa`, `supportPhone`, `supportEmail` | 400 `INVALID_SETTINGS` (out of range; `message` is a list); nothing is written |
| GET | `/admin/reports/bookings` | `reports.view` | `from`, `to` (`YYYY-MM-DD`, Kathmandu days, both included, at most 366), `format?` (`json`, `csv`) | Bookings by day and status |
| GET | `/admin/reports/revenue` | `reports.view` | same | Credited payments less settled refunds, by day and method |
| GET | `/admin/reports/top-routes` | `reports.view` | same, `limit?` (1–500, default 20) | |
| GET | `/admin/reports/vehicle-utilisation` | `reports.view` | same, `limit?` (default 100) | |

CSV downloads are sent as attachments with `Cache-Control: private, no-store`; cells a
spreadsheet would run as a formula are prefixed with a quote.

### Users and staff — `/admin/users`

| Method | Path | Permission | Request | Notes and errors |
|---|---|---|---|---|
| GET | `/admin/users` | `users.view` | `search?`, `kind?` (`customer`, `staff`), `role?`, `status?`, paging | Never returns password hashes or second-factor secrets |
| GET | `/admin/users/:id` | `users.view` | | |
| POST | `/admin/users/staff` | `users.roles` | `email`, `fullName`, `role` (a staff role) | Creates the account without a password and emails a 72-hour single-use invitation. 409 `CONFLICT` |
| POST | `/admin/users/:id/suspend` | `users.manage` | none | Ends the target's sessions. Suspending staff also needs `users.roles` (403 otherwise). 409 `OWN_ACCOUNT`, `LAST_SUPER_ADMIN` |
| POST | `/admin/users/:id/reactivate` | `users.manage` | none | Same rule for staff targets |
| PATCH | `/admin/users/:id/role` | `users.roles` | `role` | Ends the target's sessions. 409 `OWN_ROLE`, `LAST_SUPER_ADMIN` |
| POST | `/admin/users/:id/invite` | `users.roles`, 10/min | none | New invitation; the earlier link stops working. 409 `NOT_ACTIVE`, `ALREADY_ACCEPTED` |
| POST | `/admin/users/:id/mfa-reset` | `users.roles` | none | 409 `OWN_ACCOUNT` |

### Fleet

| Method | Path | Permission | Request | Notes and errors |
|---|---|---|---|---|
| GET | `/admin/suppliers` | `vehicles.view` | | |
| POST | `/admin/suppliers` | `suppliers.manage` | `name`, `phone?`, `email?` | |
| PATCH | `/admin/suppliers/:id` | `suppliers.manage` | `name?`, `phone?` (null clears), `email?` (null clears), `isActive?` | Deactivating hides the supplier's vehicles from search |
| POST | `/admin/suppliers/:id/logo` | `suppliers.manage` | multipart `file` (image) | |
| GET | `/admin/drivers` | `drivers.manage` | `search?`, paging | |
| POST | `/admin/drivers` | `drivers.manage` | `fullName`, `phone`, `licenseNumber`, `licenseExpiresOn?`, `supplierId?` | |
| PATCH | `/admin/drivers/:id` | `drivers.manage` | any of the above (`licenseExpiresOn`, `supplierId` clearable with null), `status?` | |
| GET | `/admin/vehicles` | `vehicles.view` | `search?`, `status?`, `supplierId?`, `vehicleTypeId?`, paging | |
| GET | `/admin/vehicles/:id` | `vehicles.view` | | |
| POST | `/admin/vehicles` | `vehicles.manage` (+ `pricing.manage` if a rate or discount is sent) | `supplierId`, `vehicleTypeId`, `name`, `plateNumber`, `engine`, `gear`, `seats` (1–60), `year` (1990–2100), `baseCityId`, `color?`, `withDriver?`, `selfDrive?`, `selfDriveDailyPaisa?`, `discountBps?` (0–9000), `features?` (≤20) | Created unlisted (`DRAFT`). 409 `CONFLICT` for a duplicate plate |
| PATCH | `/admin/vehicles/:id` | `vehicles.manage` (+ `pricing.manage` as above) | any of the above, `status?` (`ACTIVE`, `INACTIVE`) | `null` is refused for fields that cannot be empty |
| POST | `/admin/vehicles/:id/images` | `vehicles.manage` | multipart `file` (image) | At most 8; stored public |
| DELETE | `/admin/vehicles/:id/images/:imageId` | `vehicles.manage` | | 204 |
| GET | `/admin/vehicles/:id/documents` | `vehicles.view` | | |
| POST | `/admin/vehicles/:id/documents` | `vehicles.manage` | multipart `file`, `type` (`BLUEBOOK`, `INSURANCE`, `PERMIT`, `OTHER`), `expiresOn?` | Stored private. 409 `TOO_MANY_PENDING` (10 waiting) |
| GET | `/admin/vehicle-documents` | `verification.review` and `vehicles.view` | `status?` (default pending), paging | Review queue across vehicles |
| POST | `/admin/vehicle-documents/:id/review` | `verification.review` and `vehicles.view` | `approve`, `note?` (required to reject) | 403 `SEPARATION_OF_DUTIES` when the uploader approves; 409 `INVALID_STATE` |
| PUT | `/admin/vehicles/:id/fares/:routeId` | `pricing.manage` | `oneWayPaisa`, `roundTripPaisa`, `extraDayPaisa` | Per-vehicle fare; overrides the route fare |
| DELETE | `/admin/vehicles/:id/fares/:routeId` | `pricing.manage` | | Answers 200 |
| GET | `/admin/vehicles/:id/calendar` | `vehicles.view` | `from`, `to` | Bookings and blocks in the period |
| POST | `/admin/vehicles/:id/blocks` | `vehicles.manage` | `startsAt`, `endsAt`, `reason` | 409 `UNAVAILABLE` if it overlaps a booking or block |
| DELETE | `/admin/vehicles/:id/blocks/:blockId` | `vehicles.manage` | | 204 |

There is no route that deletes a vehicle document (known gap).

### Booking operations, cash, payments, refunds, verification

| Method | Path | Permission | Request | Notes and errors |
|---|---|---|---|---|
| GET | `/admin/bookings` | `bookings.view` | `status?`, `search?` (reference, name, phone, email), `from?`, `to?`, paging | |
| GET | `/admin/bookings/:id` | `bookings.view` | | |
| POST | `/admin/bookings/:id/approve` | `bookings.manage` | none | 409 `INVALID_TRANSITION` unless awaiting confirmation |
| POST | `/admin/bookings/:id/reject` | `bookings.manage` | `reason` | Anything paid is put up for refund in full |
| POST | `/admin/bookings/:id/cancel` | `bookings.manage` | `reason`, `refundPaisa?` | Default: full refund of what is refundable; 400 if more is asked |
| GET | `/admin/assignable-drivers` | `bookings.manage` | `search?`, paging | Driver picker; only the fields the picker shows |
| POST | `/admin/bookings/:id/driver` | `bookings.manage` | `driverId` | 409 `INVALID_STATE`, `LICENCE_EXPIRED`, `DRIVER_BUSY` |
| POST | `/admin/bookings/:id/start` | `bookings.manage` | none | 409 `DRIVER_REQUIRED`, `TOO_EARLY` (more than 6 hours before pickup), `INVALID_TRANSITION` |
| POST | `/admin/bookings/:id/complete` | `bookings.manage` | none | |
| POST | `/admin/bookings/:id/no-show` | `bookings.manage` | none | 409 `TOO_EARLY` before the pickup time |
| POST | `/admin/bookings/:id/cash` | `payments.record` | header `Idempotency-Key`; `amountPaisa` | 400 above the balance; 403 `SEPARATION_OF_DUTIES` on one's own booking; 409 `INVALID_STATE` |
| GET | `/admin/payments` | `payments.view` | `status?`, `method?`, `reconciled?`, `from?`, `to?`, paging | |
| POST | `/admin/payments/:id/reconcile` | `payments.reconcile` | none | 403 `SEPARATION_OF_DUTIES` for cash one recorded or a payment on one's own booking; 409 `NOT_RECONCILABLE` |
| GET | `/admin/refunds` | `refunds.view` | `status?`, paging | |
| POST | `/admin/refunds/:id/decision` | `refunds.decide` | `approve`, `note?` (required to decline) | 403 `SEPARATION_OF_DUTIES` for the requester or the booking's customer; 409 `INVALID_STATE`, `SURPLUS_REFUND` (money that was never owed cannot be declined) |
| POST | `/admin/refunds/:id/settle` | `refunds.decide` | `reference` (3–60) | Records a manual transfer; there is no gateway refund call. 403 `SEPARATION_OF_DUTIES`; 409 `INVALID_STATE`, `OVER_REFUND` |
| GET | `/admin/documents` | `verification.review` | `status?`, paging | Customer identity documents |
| POST | `/admin/documents/:id/review` | `verification.review` | `approve`, `note?` (required to reject), `expiresOn?` | A driving licence is approved only with a future expiry date entered by the reviewer. Own documents cannot be reviewed. 409 `INVALID_STATE` |

### Catalogue and pricing

Structure needs `catalog.manage`; anything that sets a price needs `pricing.manage`.

| Method | Path | Permission | Request |
|---|---|---|---|
| GET | `/admin/locations` | `catalog.manage` | `search?`, `type?`, `cityId?`, `isActive?`, paging |
| POST | `/admin/locations` | `catalog.manage` (+ `pricing.manage` if `pickupChargePaisa` is sent) | `name`, `district`, `type`, `cityId?` (required unless a city), `lat?`, `lng?`, `pickupChargePaisa?`, `isPopular?` |
| PATCH | `/admin/locations/:id` | as above | any of the above, `isActive?` |
| POST | `/admin/locations/:id/deactivate` | `catalog.manage` | none |
| GET | `/admin/routes` | `catalog.manage` | `fromCityId?`, `toCityId?`, `isActive?`, paging |
| POST | `/admin/routes` | `catalog.manage` | `fromCityId`, `toCityId`, `distanceKm`, `durationMin`, `bothDirections?`. 409 `ROUTE_EXISTS` |
| PATCH | `/admin/routes/:id` | `catalog.manage` | `distanceKm?`, `durationMin?`, `isActive?` |
| PUT | `/admin/routes/:id/fares/:vehicleTypeId` | `pricing.manage` | `oneWayPaisa`, `roundTripPaisa`, `extraDayPaisa` |
| DELETE | `/admin/routes/:id/fares/:vehicleTypeId` | `pricing.manage` | 204 |
| GET | `/admin/vehicle-types` | `catalog.manage` | paging |
| POST | `/admin/vehicle-types` | `catalog.manage` and `pricing.manage` | `name`, `seatMin`, `seatMax`, `dailyWithDriverPaisa`, `sortOrder?` |
| PATCH | `/admin/vehicle-types/:id` | `catalog.manage` (+ `pricing.manage` for the daily rate) | any of the above, `isActive?` |
| GET | `/admin/hourly-plans` | `catalog.manage` | `cityId?`, paging |
| POST | `/admin/hourly-plans` | `catalog.manage` | `cityId`, `name`, `hours` (1–24), `km` |
| PATCH | `/admin/hourly-plans/:id` | `catalog.manage` | `name?`, `hours?`, `km?`, `isActive?` |
| PUT | `/admin/hourly-plans/:id/prices/:vehicleTypeId` | `pricing.manage` | `pricePaisa` |
| DELETE | `/admin/hourly-plans/:id/prices/:vehicleTypeId` | `pricing.manage` | 204 |
| GET | `/admin/tour-packages` | `catalog.manage` | `search?`, `cityId?`, `isActive?`, paging |
| GET | `/admin/tour-packages/:id` | `catalog.manage` | |
| POST | `/admin/tour-packages` | `catalog.manage` | `cityId`, `title`, `slug?`, `nights`, `days`, `summary`, `itinerary?` (≤60 of `{ day, title, detail }`), `isPopular?`. Created hidden |
| PATCH | `/admin/tour-packages/:id` | `catalog.manage` | any of the above, `isActive?` (409 until a price is set) |
| DELETE | `/admin/tour-packages/:id` | `catalog.manage` | 204; 409 `IN_USE` if it has bookings |
| POST | `/admin/tour-packages/:id/image` | `catalog.manage` | multipart `file` (image) |
| PUT | `/admin/tour-packages/:id/prices/:vehicleTypeId` | `pricing.manage` | `pricePaisa` |
| DELETE | `/admin/tour-packages/:id/prices/:vehicleTypeId` | `pricing.manage` | 204 |
| GET | `/admin/hot-deals` | `catalog.manage` | `status?`, `vehicleId?`, paging |
| POST | `/admin/hot-deals` | `catalog.manage` and `pricing.manage` | `vehicleId`, `fromLocationId`, `toLocationId`, `availableFrom`, `availableUntil` (window at most 24 hours, in the future), `pricePaisa` |
| POST | `/admin/hot-deals/:id/cancel` | `catalog.manage` | none. 409 `DEAL_BOOKED` |

### Promotions — `/admin/promotions` (`promotions.manage`)

| Method | Path | Request | Notes |
|---|---|---|---|
| GET | `/admin/promotions` | `search?`, `isActive?`, paging | |
| POST | `/admin/promotions` | `code` (3–30, stored upper case), `description`, `type` (`PERCENT` 1–100, `FIXED` paisa), `value`, `maxDiscountPaisa?`, `minAmountPaisa?`, `startsAt`, `endsAt`, `usageLimit?`, `perUserLimit?`, `serviceTypes?` | 409 `CONFLICT` for a duplicate code |
| PATCH | `/admin/promotions/:id` | any of the above, `isActive?` | 409 `PROMO_REDEEMED` when changing the code or type of a used promo |
| POST | `/admin/promotions/:id/deactivate` | none | |
| GET | `/admin/promotions/:id/redemptions` | paging | Customers by id only |

### Content — `/admin/content`, `/admin/newsletter` (`content.manage`)

| Method | Path | Request | Notes |
|---|---|---|---|
| GET | `/admin/content/pages` | `search?`, `published?`, paging | Without bodies |
| GET | `/admin/content/pages/:slug` | | |
| POST | `/admin/content/pages` | `slug` (2–60, lower case, digits, dashes), `title`, `bodyMd` (≤50,000), `published?` | Draft by default. 409 `CONFLICT` |
| PATCH | `/admin/content/pages/:slug` | `title?`, `bodyMd?`, `published?` | |
| DELETE | `/admin/content/pages/:slug` | | 204 |
| GET | `/admin/content/faqs` | paging | |
| POST | `/admin/content/faqs` | `question`, `answer`, `sortOrder?`, `published?` | |
| PATCH | `/admin/content/faqs/:id` | any of the above | |
| DELETE | `/admin/content/faqs/:id` | | 204 |
| GET | `/admin/newsletter/subscribers` | `search?`, `format?` (`json`, `csv`), paging | The CSV export is written to the audit log |

Markdown is stored and returned as text. Rendering and sanitising it is done by the web app.

## Coverage of this specification by tests

- Every admin route is listed in a permission matrix that is checked for completeness
  against the controllers: `apps/api/test/admin.int-spec.ts` (fleet and operations) and
  `apps/api/test/manage-authz.int-spec.ts` (the rest). The vehicle-document and
  driver-picker routes are also covered by `apps/api/test/admin-gaps.int-spec.ts`.
- Known gap (from `docs/LIVE_PROGRESS.md`): some admin update bodies in the catalogue,
  promotion and content controllers still use a validator that lets `null` through for a
  required column, which then fails in the database and is answered as 500 instead of 400.
  The fleet controllers were corrected (`Given()` / `Clearable()` in `fleet.controller.ts`).
- The notification routes have no integration test that calls them directly.
