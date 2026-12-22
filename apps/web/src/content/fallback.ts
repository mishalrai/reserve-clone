import { minutesLabel, refundPolicy, refundSummary, type SiteSettings } from '@/lib/settings';

/**
 * Built-in copy for the information pages, written for Sawari. It is shown when the content
 * service has no published page for a slug. The figures in it (lead time, hold length, refund
 * tiers, the advance rule) are not written here: they are filled in from the public settings,
 * the same values the booking system enforces.
 */
export interface FallbackPage {
  title: string;
  intro: string;
  updated: string;
  bodyMd: string;
}

const bullets = (lines: string[]): string => lines.map((l) => `- ${l}`).join('\n');

export function fallbackPages(s: SiteSettings): Record<string, FallbackPage> {
  const lead = s.minLeadMinutes > 0 ? minutesLabel(s.minLeadMinutes) : null;
  const hold = minutesLabel(s.holdMinutes);
  const policy = refundPolicy(s);
  return {
  'how-it-works': {
    title: 'How Sawari works',
    intro: 'From search to drop-off in six steps. No app to install: everything happens on this site.',
    updated: '2026-12-22',
    bodyMd: `
## 1. Choose what you need
Pick **Trips** for a one-way ride, a round trip or a self-drive rental, or **Tours** for a multi-day package or a few hours of driving inside a city.

## 2. Tell us where and when
Choose your pickup and destination (cities, airports and hotels are all searchable), then a date and a time. Times are on the hour or half hour, in Nepal time${lead ? `, and pickups must be at least ${lead} ahead` : ''}.

## 3. Compare vehicles
You see only vehicles that are free for your trip, each with its full price. Open **View info** for photos, the cost breakdown and what is and is not included.

## 4. Reserve and check out
Press **Select** and the vehicle is held for you for ${hold} while you fill in your contact details and pickup point. Nobody else can take it during that time.

## 5. Pay your way
Pay the driver in cash on the day, or pay online through connectIPS, either in full or as an advance with the balance in cash. Cash bookings are confirmed by our team; online payments are confirmed as soon as the bank tells us the money has arrived.

## 6. Travel
Your driver's name and phone number appear in **My bookings** before the trip. If your plans change, you can cancel there and see the refund before you confirm.

## Changing or cancelling
Open the booking in [My bookings](/account/bookings) and choose **Cancel booking**. The refund is worked out from how far ahead you cancel; the details are in our [terms](/terms).
`,
  },
  terms: {
    title: 'Terms and conditions',
    intro: 'The rules for booking and travelling with Sawari. Please read them before you book.',
    updated: '2026-12-22',
    bodyMd: `
## 1. Who we are
Sawari is an online booking service for vehicles in Nepal. Vehicles and drivers are provided by independent operators that we vet and manage. When you book, you agree to these terms.

## 2. Your account
You need an account to book. Keep your sign-in details to yourself and tell us straight away if you think someone else has used your account. We may ask you to confirm it is you (with your password or an emailed code) before sensitive changes such as adding a phone number, changing your password or closing your account.

## 3. Searching and prices
- Prices are shown in Nepalese rupees for the whole vehicle, not per person.
- The price shown when you reserve a vehicle is the price of that booking. It is made up of the transport cost, any pickup or drop-off charge, less any discount or promo code.
- Pickup times are on the hour or half hour, Nepal time${lead ? `, and must be at least ${lead} ahead` : ''}. Bookings are taken up to ${s.maxAdvanceDays} days ahead.

## 4. Reservations (holds)
When you select a vehicle we hold it for you for ${hold} so you can complete checkout. If the time runs out before you book, the hold ends, the vehicle goes back on sale and nothing is charged. You can have at most two reservations open at once.

## 5. Booking and payment
- **Cash:** you pay on the day. Cash bookings are reviewed by our team and are confirmed only when we tell you so.
- **Online (connectIPS):** you may pay in full, or pay an advance of ${s.advancePercent}% of the total and the balance in cash. After you press Book now you have 15 minutes to complete the payment at your bank; if you do not, the booking expires and the vehicle is released.
- We confirm every online payment with the bank ourselves. A booking is paid only when the bank confirms it, whatever a return page may say.
- If a payment arrives that was not owed (for example a second payment for the same booking, or a payment that completes after the booking has expired), it is returned in full.
- To keep vehicles available for everyone, an account may hold only a limited number of bookings on which nothing has been paid.

## 6. Promo codes
One promo code can be used per booking. Codes may have a minimum booking amount, an expiry date, a limit on how many times they can be used, and may apply only to certain services. A code is used up when the booking is placed and given back if the booking is cancelled.

## 7. Cancellation and refunds
You can cancel a booking online at any time before the pickup time, from My bookings. What you get back depends on how you paid and how much notice you give:

**If you paid in full**
${bullets(policy.full)}

**If you paid an advance**
${bullets(policy.advance)}

**If you chose cash** nothing has been paid, so nothing is refunded.

The exact refund is shown to you before you confirm a cancellation. Refunds are reviewed by our finance team and returned to the account the payment came from. If we have to cancel or decline a booking, anything you paid for it is returned in full.

## 8. Trips with a driver
The price includes the vehicle, a professional driver, fuel, parking and vehicle insurance. It does not include road tolls and government taxes, airport entry charges, extra pickups or drop-offs, or a night allowance for driving between 9:00 PM and 6:00 AM; these are paid at cost, directly. Use beyond what you booked is charged separately by agreement.

## 9. Self-drive rentals
- You must have an **approved driving licence** on your account before a self-drive booking can be placed, and it must be valid for the whole rental. Upload it in your profile; we review documents before approving them.
- The vehicle comes with a full tank or full charge and must be returned the same way.
- Fuel or charging, tolls, parking and traffic fines during the rental are yours to pay, as is damage caused by prohibited use or not covered by insurance.
- Late returns are charged. The vehicle may not leave Nepal.

## 10. Hot deals
A hot deal is one vehicle on a fixed route, at a fixed price, starting within a stated time window. Each deal can be booked once. Vehicle discounts do not apply on top of a deal price.

## 11. Your responsibilities
Be at the pickup point on time, give accurate contact details, and do not carry more passengers than the vehicle seats. If you are not there and cannot be reached, the booking may be marked as a no-show and is not refunded.

## 12. Changes by us
Road closures, weather or breakdowns sometimes force a change. If the vehicle you booked cannot run we will offer an equivalent one or a full refund of what you paid.

## 13. Your data
We use your details to run your booking and to contact you about it. See the [privacy policy](/privacy).

## 14. Contact
Questions about a booking or these terms: see the [contact page](/contact).
`,
  },
  privacy: {
    title: 'Privacy policy',
    intro: 'What we collect, why, and the choices you have.',
    updated: '2026-12-22',
    bodyMd: `
## What we collect
- **Account details:** your name, email address and, if you add one, your mobile number.
- **Booking details:** trips you book, pickup and drop-off points, flight number and notes you choose to give, and who to contact for the trip.
- **Payment records:** the amount, the method and the bank's reference for each online payment. We never see or store your bank sign-in details; you enter those on the bank's own page.
- **Identity documents:** only if you upload them, for example a driving licence for self-drive.
- **Security information:** the devices signed in to your account, with their IP address and browser, so you can review and sign them out.

## How we use it
To make and manage your bookings, to send confirmations and updates by email or SMS, to prevent fraud and misuse, and to meet our legal and accounting duties. We send offers by email only if you have opted in, and you can switch that off in your profile at any time.

## Who sees it
The operator and driver of your trip receive what they need to carry it out: your name, phone number, pickup details and notes. Payment providers receive what they need to process a payment. Uploaded identity documents are stored privately and can be opened only by you and the staff who review them. We do not sell personal data.

## How we protect it
The connection to this site is encrypted. Your sign-in session is kept in a cookie that page scripts cannot read, and the short-lived access key is held only in the page's memory. Sensitive changes need your password or an emailed code.

## Cookies
We use one essential cookie to keep you signed in. We do not use advertising cookies.

## Keeping and deleting
You can close your account from your profile. When you do, your personal details and documents are erased. Booking and payment records are kept, without your personal details, because the law requires financial records to be retained.

## Your choices
You can see and correct your name and phone number in your profile, withdraw a document that has not been approved, review your signed-in devices, and close your account. For anything else, [contact us](/contact).
`,
  },
  about: {
    title: 'About Sawari',
    intro: 'Sawari means "a ride". We make it simple to book a good one anywhere in Nepal.',
    updated: '2026-12-22',
    bodyMd: `
## Why we built it
Arranging a vehicle in Nepal has usually meant phone calls, comparing quotes by message and hoping the car turns up. We wanted the opposite: see what is actually available, see the whole price, and book it in a few minutes.

## What you can book
- **One-way and round trips** between cities, with a driver.
- **Self-drive rentals** by the day.
- **Tour packages** by vehicle, for popular multi-day routes.
- **Hourly hire** for getting around inside a city.
- **Hot deals**: vehicles already heading your way, at a fixed lower price.

## How we work with operators
Every vehicle on Sawari belongs to an operator we have checked. We look at the vehicle, its documents and its drivers before it is listed, and we remove vehicles that fall short.

## Fair and clear
The price you reserve is the price you pay. What is and is not included is listed on every vehicle, and our [cancellation rules](/terms) are the same ones the booking system applies automatically.
`,
  },
  contact: {
    title: 'Contact us',
    intro: 'We are happy to help with a booking, a payment or planning a trip.',
    updated: '2026-12-22',
    bodyMd: `
## Before you call
- To change or cancel a trip, open it in [My bookings](/account/bookings). You will see the refund before you confirm.
- If you paid online and are not sure it went through, open the booking: it shows every payment attempt and its result as confirmed by the bank.
- Common questions are answered in the [FAQ](/faq).

## Multi-city trips and groups
Trips with several stops, and large groups that need more than one vehicle, are arranged by phone for now. Tell us the route and dates and we will price it for you.
`,
  },
  };
}

export const fallbackFaqs = (s: SiteSettings): { question: string; answer: string }[] => [
  { question: 'Do I need an account to book?', answer: 'Yes. You can search without one, and we ask you to sign in or register when you select a vehicle. Registering takes a minute: we email you a code to confirm your address.' },
  { question: 'How long is a vehicle held for me?', answer: `${minutesLabel(s.holdMinutes).replace(/^./, (c) => c.toUpperCase())} from the moment you press Select. A countdown on the checkout page shows the time left. If it runs out, nothing is charged and you can search again.` },
  { question: 'How can I pay?', answer: `In cash on the day, or online through connectIPS. Online you can pay in full, or pay an advance (${s.advancePercent}% of the total) and the balance in cash.` },
  { question: 'When is my booking confirmed?', answer: 'Online payments confirm the booking as soon as the bank confirms the payment to us. Cash bookings are checked by our team first; you get an email and a notification when they are confirmed.' },
  { question: 'What happens if I cancel?', answer: refundSummary(s) },
  { question: 'What is included in the price?', answer: 'For trips with a driver: the vehicle, the driver, fuel, parking and insurance. Tolls, airport entry charges and the driver’s night allowance are extra. Each vehicle lists its inclusions and exclusions under View info.' },
  { question: 'What do I need for self-drive?', answer: 'An approved driving licence on your account. Upload it in your profile under Identity documents and wait for it to be approved before booking.' },
  { question: 'Can I book for the same day?', answer: s.minLeadMinutes > 0 ? `Yes, as long as the pickup is at least ${minutesLabel(s.minLeadMinutes)} away and a vehicle is free.` : 'Yes, as long as a vehicle is free.' },
  { question: 'What are hot deals?', answer: 'Vehicles that would otherwise travel a route empty, offered at a fixed lower price for a pickup within a set time window. Each deal can be booked once.' },
  { question: 'Can I book a trip with several stops?', answer: 'Not online yet. Call us and we will plan and price a multi-city trip for you.' },
  { question: 'Which time zone are the times in?', answer: 'All times on Sawari are Nepal time (UTC+5:45), wherever you are when you book.' },
];
