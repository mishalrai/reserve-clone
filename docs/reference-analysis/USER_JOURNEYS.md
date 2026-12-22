# User Journeys — reservenepal.com

Each journey records what was actually seen. "Not observed" means we did not see it and make
no claim about it. Nothing was submitted on the reference.

## J-1 Search and choose a one-way trip

| Aspect | Observation |
|---|---|
| Starting page | `/`, Trips › One Way |
| Interactions | Type a destination, pick a result; calendar opens; pick a day; time list opens; pick a slot; "Search Vehicle"; on results use filters/sorts, "View Info", "Select" |
| Fields | Pickup location, destination, pickup date, pickup time, vehicle type |
| Required | Destination, an explicitly chosen date and time |
| Validation | "Pickup Date and Time is required" when not chosen; past days disabled; pickup excluded from destination results |
| Pricing changes | Price shown per vehicle; original price struck through when discounted; Cost Breakdown tab itemises it |
| Availability changes | Not observed before selection; "Select" creates a timed hold |
| Confirmation | Not observed |
| Error handling | Field-level messages only |
| Redirects | Home → `/trips/list?…` → (signed in) `/trips/checkout/:id?key=…` |
| Final result | Checkout screen with a hold countdown |

## J-2 Round trip

| Aspect | Observation |
|---|---|
| Starting page | `/`, Trips › Round Trip |
| Interactions | As J-1, with return date and time enabled |
| Fields | Pickup, destination, pickup date/time, return date/time, vehicle type |
| Required / Validation / Pricing / Availability / Confirmation / Errors / Redirects / Result | Not observed (search not run) |

## J-3 Self drive

| Aspect | Observation |
|---|---|
| Starting page | `/`, Trips › Self Drive |
| Interactions | Pick pickup date/time, then return date/time; "Search Vehicle" |
| Fields | Pickup location, pickup date/time, return date/time, vehicle type; destination disabled |
| Required | Pickup and return date/time |
| Validation | Not observed beyond the date/time requirement |
| Pricing changes | One total for the rental period (₨27,000 for 2 days) |
| Availability changes | Not observed |
| Confirmation | Not observed |
| Error handling | Not observed |
| Redirects | Home → `/trips/list?…subServiceType=self-drive` |
| Final result | Results list with "Self Drive" badge; checkout not opened for this service |

## J-4 Tour package (vehicle-based)

| Aspect | Observation |
|---|---|
| Starting page | `/`, Tours › Packages |
| Interactions | Choose city; package list enables; choose package; date and time; "Search Vehicle" |
| Fields | City, package, pickup date/time, vehicle type |
| Required | City, package, chosen date and time |
| Validation | "Pickup Date and Time is required" |
| Pricing changes | Flat price per vehicle for the package |
| Availability changes | Not observed |
| Confirmation | Not observed |
| Error handling | Field-level message |
| Redirects | Home → `/tours/list?…subServiceType=package` |
| Final result | Results list; vehicle information dialog |

## J-5 Hourly rental inside a city

| Aspect | Observation |
|---|---|
| Starting page | `/`, Tours › By The Hour (also "Search Now" on the home hourly cards, not followed) |
| Interactions | Choose city; duration list enables; choose duration; date and time; "Search Vehicle" |
| Fields | City, duration (4 Hours / 40 Km, 8 Hours / 80 Km), pickup date/time, vehicle type |
| Required | City, duration, chosen date and time |
| Validation | Not observed beyond required fields |
| Pricing changes | Flat price per vehicle for the plan |
| Availability changes | Not observed |
| Confirmation | Not observed |
| Error handling | Not observed |
| Redirects | Home → `/tours/list?…subServiceType=city-by-hour` |
| Final result | Results list; vehicle information dialog |

## J-6 Per-person tour packages

| Aspect | Observation |
|---|---|
| Starting page | `/`, Tours › Tour Packages |
| Interactions | City select opened: no options |
| Fields | Start city, travel date/time, adults, children |
| Required | City, date and time |
| Validation | "City is required", "Pickup Date and Time is required" |
| Everything else | Not observed |

## J-7 Hot deals

| Aspect | Observation |
|---|---|
| Starting page | `/` carousel or `/hot-deals` |
| Interactions | Browse; filter by pickup, destination, date, engine; sort; route chips |
| Fields | Pickup location, destination location, pickup date |
| Pricing changes | Fixed price per deal |
| Availability changes | Each deal shows an availability window; behaviour after booking not observed |
| Required / Validation / Confirmation / Errors / Redirects / Result | Not observed ("Select" not followed) |

## J-8 Sign in, sign up, one-time code

| Aspect | Observation |
|---|---|
| Starting page | Header "Sign in" / "Register", or "Select" on a vehicle while signed out |
| Interactions | Dialog switches between password sign-in, one-time-code sign-in and sign-up |
| Fields | Sign in: email, password. OTP: email or phone. Sign up: full name, email, password |
| Required / Validation | Not observed (no form submitted) |
| Confirmation / Errors / Redirects | Not observed |
| Final result | After the owner signed in with Google in their own tab, the header showed a bell and an avatar |

## J-9 Checkout

| Aspect | Observation |
|---|---|
| Starting page | "Select" on a result while signed in |
| Interactions | Fill contact, pickup and drop-off points; choose payment method; optional promo code; marketing checkbox |
| Fields | Full name, phone (+country code), email, pickup point, drop-off point, payment method, promo code, marketing consent |
| Required | Not observed (not submitted) |
| Validation | Not observed |
| Pricing changes | Summary shows transport cost, pickup/drop-off charge, discount and total; promo effect not observed |
| Availability changes | Vehicle is held; countdown about six minutes; expiry behaviour not observed |
| Confirmation | Not observed |
| Error handling | Not observed |
| Redirects | Not observed |
| Final result | Not observed |

## J-10 Account

| Aspect | Observation |
|---|---|
| Starting page | Avatar menu |
| Interactions | My Profile, My Bookings (switch for cancelled trips), Notifications, Change Password, Logout |
| Fields | Profile shows full name, email, mobile number; change-password shows one password field ("Set Password") for a Google account |
| Validation / Errors | Not observed (nothing submitted) |
| Final result | Empty bookings and notifications lists |

## J-11 Cancel a booking

Not observed. The terms state it can be done online, in the app, or through customer
service, and define refund percentages (see PRICING_RULES.md).

## J-12 Newsletter

| Aspect | Observation |
|---|---|
| Starting page | `/`, newsletter banner |
| Fields | Email address |
| Everything else | Not observed (not submitted) |
