# Reference Gaps

What we could not learn from the reference, how we are filling each gap, and what needs the
owner's decision.

## Needs an owner decision

| # | Gap | Default we proceed with |
|---|---|---|
| G-1 | Per-person "Tour Packages" (adults/children): the form exists but its city list was empty, so results, pricing and booking are unknown | Not built. Vehicle-based Packages and Hourly are built. Say if per-person tours should be designed |
| G-2 | The refund rule for full payments cancelled between 48 and 24 hours before pickup is undefined in the terms | Treated as the 50% tier (the less generous neighbour); configurable in settings |
| G-3 | Per-day pricing is stated for "more than 5 days" and lump sum for "4 days or less"; exactly 5 days is undefined | Lump sum up to and including 4 days, per day from 5 days |
| G-4 | Advance payment amount is not stated | 20% of the total, configurable |
| G-5 | Card payments go through a bank gateway we have no access to | Interface and configuration only; not offered at checkout until configured |

## Filled by independent design

| # | Gap | Our design |
|---|---|---|
| G-6 | Everything after "Book Now" (confirmation, gateway hand-off, failure handling) | Booking state machine and payment flow described in ARCHITECTURE.md |
| G-7 | Booking detail and cancellation screens | Built from the stated policy |
| G-8 | Rate cards and pricing formulas | Route fares, per-day rates, plan and package prices per vehicle class, managed in admin |
| G-9 | When "Pickup/Dropoff Charge" is non-zero | A per-location charge (for example airports), default zero |
| G-10 | Hold duration and expiry behaviour | Six minutes, configurable; expired holds release the vehicle |
| G-11 | Password rules, code length and expiry, lockout | Defined in SECURITY_ARCHITECTURE.md |
| G-12 | Identity and licence verification | Document upload by the customer, review by staff; required before a self-drive booking is confirmed |
| G-13 | How airport transfers capture flight details | Optional flight number at checkout when a location is an airport |
| G-14 | The whole back office | Internal admin dashboard |
| G-15 | Suppliers and drivers | Admin-managed records; no supplier or driver logins |
| G-16 | Notification channels and wording | In-app, email and SMS with our own templates |
| G-17 | Tablet and mobile layouts | Our own responsive design |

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
