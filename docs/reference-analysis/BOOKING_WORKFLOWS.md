# Booking Workflows — reservenepal.com

Labels: **Confirmed**, **Stated**, **Unknown** (see WEBSITE_MAP.md).

## Shared behaviour (Confirmed)

- Date picker: calendar; past days are disabled. Choosing a date opens the time list.
- Time list: 30-minute slots, starting at 6:00 AM and running through 5:30 AM.
- Choosing a destination (or city/plan) auto-opens the date picker.
- The form shows today's date and 10:00 AM as a display default, but the search is rejected
  with "Pickup Date and Time is required" until a date and time are actually chosen.
- Vehicle type select: Car/SUV, Scorpio, Hiace, Mini-Bus, Bus.
- Search state is carried entirely in the URL.
- "Select" while signed out opens the sign-in dialog; signed in, it creates a checkout with a
  timed hold.

## W-1 One way (Confirmed)

Fields: pickup location (prefilled Kathmandu), destination, pickup date/time, vehicle type.
Return date shown as "N/A", disabled.

Location autocomplete: placeholders "From City, Airport, Hotel" / "To City, Airport, Hotel";
server search as you type, 10 results; each result shows a name and a district or area;
results include cities, airports, hotels and other points of interest; the chosen pickup is
excluded from destination results.

Observed: Kathmandu → Pokhara, Car/SUV: two vehicles at ₨12,450, original ₨16,599.

## W-2 Round trip (form Confirmed; results not exercised)

Same as one way with return date/time enabled.

## W-3 Self drive (Confirmed)

Destination disabled ("No Destination"). Pickup and return date/time. Cards carry a
"Self Drive" badge in place of "Fuel" and "Driver".

Observed: Kathmandu, 2 days, Car/SUV: ₨27,000.

Licence or identity checks during booking: Unknown. The terms state minimum age 20 and a
government photo ID.

## W-4 Multi city (Confirmed as unavailable)

"Coming Soon — Multicity booking feature is under development. Contact us for Multi-City
Booking" with the phone number.

## W-5 Tours › Packages (Confirmed)

Fields: city (Kathmandu, Pokhara), package (enabled after city), pickup date/time, vehicle
type. Packages seen for Kathmandu:

- Kathmandu to Pokhara, Lumbini, Chitwan (4 Night / 5 Days)
- Kathmandu to Rara Tal (6 Night / 7 Days)
- Kathmandu to Manang Kharsayang Ghumba (2 Night / 3 Days)
- Kathmandu to Muktinath (3 Night / 4 Days)
- Kathmandu to Mustang Upper (6 Night / 7 Days)
- Kathmandu to Kalinchowk (1 Night / 2 Days)
- Kathmandu Valley Full Day Sight Seeing, Bhaktapur / Changunarayan (Only 8 hours, 80KM)
- Kathmandu, Chitwan, Pokhara (2N/3D)

Observed: Kalinchowk, Car/SUV: four vehicles at ₨16,500, no discount. The site says these
packages "currently include vehicle service only" (Stated). No itinerary tab was present.

## W-6 Tours › By the hour (Confirmed)

Fields: city, duration (enabled after city): **4 Hours / 40 Km**, **8 Hours / 80 Km**;
pickup date/time; vehicle type.

Observed: Kathmandu, 8h/80km, Car/SUV: four vehicles at ₨5,000.

## W-7 Tours › Tour Packages, per person (form Confirmed; results Unknown)

Fields: start city, travel date/time, adults (default 1), children (default 0); button
"Search Tours". The city list was empty, so no search could be run. Validation seen:
"City is required".

## W-8 Hot deal (listing Confirmed; booking not exercised)

A deal is one vehicle on a fixed route with an availability window on a date and a fixed
price. "Book Now" / "Select" on a deal was not followed.

## W-9 Transfers: airport and hotel (Stated)

Described on How it works (airport pickup with name card, flight number, hotel transfers).
In the UI there is no separate transfer product: airports and hotels are selectable
locations in trip search, and checkout has free-text pickup and drop-off points. No flight
number field was seen at checkout.

## W-10 Checkout (Confirmed up to, not including, submission)

1. "Select" → `/trips/checkout/:id?key=:uuid`.
2. Hold banner with countdown: 5:45 remaining when first read (about six minutes).
3. Contact: full name and email prefilled from the account; phone with country code
   (+977 default) empty.
4. Pickup point and drop-off point.
5. Payment method: Cash (default), Pay By Card, Connect IPS.
6. Optional promo code.
7. Marketing-email checkbox, "Book Now".

After "Book Now": confirmation screen, gateway redirect, failure handling, advance versus
full payment choice — all Unknown.

## W-11 After booking (Stated / Unknown)

- Confirmation includes booking confirmation, payment summary, vehicle details, driver
  details shared before the trip, support contacts (Stated).
- Cancellation is possible online, in the app or through customer service (Stated); the
  screens are Unknown.
- Bookings list has a "Show cancelled trips" switch (Confirmed).
