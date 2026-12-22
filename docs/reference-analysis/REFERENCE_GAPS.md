# Reference Gaps

What we could not learn from the reference, how we are filling each gap, and what needs the
owner's decision.

The "Gap" columns record what was observed and are unchanged. The "Implementation status"
columns describe our code on 2026-12-22 (commit `fe97c60`), in the backlog's words: Verified
(automated tests named in IMPLEMENTATION_BACKLOG.md passed locally and in GitHub CI; never on
staging), Implemented (built, no passing test to name), Blocked, Not built.

## Needs an owner decision

| # | Gap | Default we proceed with | Implementation status (2026-12-22) |
|---|---|---|---|
| G-1 | Per-person "Tour Packages" (adults/children): the form exists but its city list was empty, so results, pricing and booking are unknown | Not built. Vehicle-based Packages and Hourly are built. Say if per-person tours should be designed | Per-person tours Not built. Vehicle-based packages and hourly Verified (CAT-05, CAT-06). Decision still open |
| G-2 | The refund rule for full payments cancelled between 48 and 24 hours before pickup is undefined in the terms | Treated as the 50% tier (the less generous neighbour); configurable in settings | Verified: default tiers are 90% at 48 hours or more and 50% from 12 hours, so 48 to 24 hours gives 50%. Staff can change the tiers in Admin → Settings (BKG-10, ADM-17). Decision still open |
| G-3 | Per-day pricing is stated for "more than 5 days" and lump sum for "4 days or less"; exactly 5 days is undefined | Lump sum up to and including 4 days, per day from 5 days | Verified: setting `lumpSumMaxDays`, default 4 (BKG-05). Decision still open |
| G-4 | Advance payment amount is not stated | 20% of the total, configurable | Verified: setting `advancePercent`, default 20, allowed 5 to 90 (PAY-02). Decision still open |
| G-5 | Card payments go through a bank gateway we have no access to | Interface and configuration only; not offered at checkout until configured | Not built beyond a payment-method value; never offered, and refused if requested (PAY-01). Blocked on a bank gateway |

Decisions that have come up since, not about the reference: whether suppliers should get their
own login (currently no; out of scope unless the owner asks), whether one finance person may
both approve and settle a refund (currently yes), and whether admins may suspend other staff
(currently only super admins). They are listed in RELEASE_CHECKLIST.md.

## Filled by independent design

| # | Gap | Our design | Implementation status (2026-12-22) |
|---|---|---|---|
| G-6 | Everything after "Book Now" (confirmation, gateway hand-off, failure handling) | Booking state machine and payment flow described in ARCHITECTURE.md | Verified against the payment simulator only (BKG-09, PAY-04, PAY-05). The real gateway hand-off is Blocked on ConnectIPS UAT credentials (PAY-03) |
| G-7 | Booking detail and cancellation screens | Built from the stated policy | Verified (BKG-10, BKG-14) |
| G-8 | Rate cards and pricing formulas | Route fares, per-day rates, plan and package prices per vehicle class, managed in admin | Verified in the API (BKG-04, ADM-11, ADM-13). The admin screens for them are Implemented without a browser test (UI-05) |
| G-9 | When "Pickup/Dropoff Charge" is non-zero | A per-location charge (for example airports), default zero | Verified (CAT-03: "adds the airport pickup charge…") |
| G-10 | Hold duration and expiry behaviour | Six minutes, configurable; expired holds release the vehicle | Verified (BKG-01, BKG-03). Known gap: an expired hold can show as reserved to its owner for up to 20 seconds |
| G-11 | Password rules, code length and expiry, lockout | Defined in SECURITY_ARCHITECTURE.md | Verified (AUTH-01 to AUTH-10) |
| G-12 | Identity and licence verification | Document upload by the customer, review by staff; required before a self-drive booking is confirmed | Verified (CUS-04, ADM-21, BKG-13) |
| G-13 | How airport transfers capture flight details | Optional flight number at checkout when a location is an airport | Implemented, with a difference from the design: the optional field is shown at every checkout, not only when a location is an airport. It is validated; no test sends one (BKG-06) |
| G-14 | The whole back office | Internal admin dashboard | API Verified; screens partly Verified, partly Implemented (see FUNCTIONALITY_MATRIX.md, Operations) |
| G-15 | Suppliers and drivers | Admin-managed records; no supplier or driver logins | Verified (ADM-03, ADM-06) |
| G-16 | Notification channels and wording | In-app, email and SMS with our own templates | In-app notices are created (tested) but the screen and its routes have no test (CUS-01). Email and SMS delivery Blocked on provider credentials; nothing has ever been sent (CUS-02) |
| G-17 | Tablet and mobile layouts | Our own responsive design | Verified at 390, 768 and 1280 px in a resized desktop browser, not on real devices (UI-10, UI-11) |

## Not investigated

- The privacy policy text, the marketing domain (about, FAQ, blog) and the mobile apps.
- Round-trip results, hot-deal booking, the forgot-password screen.
- Currency options other than NPR; language options.
- Any gateway page.

## Things on the reference we deliberately do not reproduce

- Its name, logo, copy, images and data.
- The inclusion list shown unchanged on self-drive results (it mentions a driver); ours
  differs by service.
- The display default of today 10:00 AM that the search then rejects; our form starts empty.
