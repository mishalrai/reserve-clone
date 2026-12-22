#!/usr/bin/env node
// Contention: N signed-in customers try to hold the same vehicle for the same time at once.
// Exactly one may succeed; everyone else must be told the vehicle is taken (409).
//
//   LOAD_PASSWORD=... node load/hold-contention.mjs <base-url> [--users 20] [--rounds 3]
//        [--email-pattern load-%04d@example.test] [--from Kathmandu] [--to Pokhara] [--keep]
//
// Accounts: verified customers that already exist, one per virtual user. The seed creates them:
//   SEED_LOAD_USERS=20 SEED_LOAD_PASSWORD=... pnpm --filter @sawari/api db:seed
// The password is read from LOAD_PASSWORD, never from the command line.
//
// Each round picks a vehicle and a pickup time nobody has booked, releases all users at the
// same instant, and afterwards cancels the winning hold (unless --keep) so rounds do not
// interfere. Prints one JSON report with p50/p95/p99 of the hold request and the outcome of
// every round. Exit code 1 unless every round had exactly one winner and no unexpected status.
//
// Sign-in is rate limited (10 a minute per client), so use an instance started with
// RATE_LIMIT_DISABLED=true — never production.
import { randomUUID } from 'node:crypto';
import { environment, findCity, finish, getJson, intArg, ktmAt, latencySummary, parseArgs, randomInt, timed } from './lib.mjs';

const args = parseArgs(process.argv.slice(2), { users: '20', rounds: '3', emailPattern: 'load-%04d@example.test', from: 'Kathmandu', to: 'Pokhara' });
const users = intArg(args.users, 'users', 2, 500);
const rounds = intArg(args.rounds, 'rounds', 1, 50);
const password = process.env.LOAD_PASSWORD;
if (!password) throw new Error('LOAD_PASSWORD is required (the password of the load-test accounts)');
const base = args.baseUrl;
const api = `${base}/api/v1`;
const json = { 'content-type': 'application/json' };

const emailFor = (i) => String(args.emailPattern).replace(/%0?(\d*)d/, (_, width) => String(i).padStart(Number(width) || 0, '0'));

// Sign in, a few at a time: each login is a deliberately expensive password hash on the server.
const sessions = [];
const loginLatency = [];
for (let i = 1; i <= users; i += 5) {
  const batch = Array.from({ length: Math.min(5, users - i + 1) }, (_, k) => i + k);
  const results = await Promise.all(
    batch.map(async (n) => {
      const email = emailFor(n);
      const r = await timed(`${api}/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ email, password }) });
      if (r.status !== 200 || !r.body?.accessToken) throw new Error(`Sign-in failed for ${email}: ${r.status || r.error} ${r.body?.message ?? ''}`);
      loginLatency.push(r.ms);
      return { email, token: r.body.accessToken };
    }),
  );
  sessions.push(...results);
}

const from = await findCity(base, args.from);
const to = await findCity(base, args.to);

const roundReports = [];
const holdLatency = [];
let unexpected = 0;

for (let round = 1; round <= rounds; round++) {
  // A slot far enough out, at a random half hour, where at least one vehicle is free.
  const trip = {
    service: 'ONE_WAY',
    pickupLocationId: from.id,
    destinationLocationId: to.id,
    pickupAt: ktmAt(randomInt(10, 300), randomInt(5, 20), randomInt(0, 1) * 30),
  };
  const found = await getJson(`${api}/search/vehicles?${new URLSearchParams(trip)}`);
  if (!found.items.length) throw new Error(`No vehicle free for ${trip.pickupAt}; is the catalogue seeded?`);
  const vehicle = found.items[0].vehicle;
  const body = JSON.stringify({ ...trip, vehicleId: vehicle.id });

  // Everyone waits on the same promise and is released in one tick.
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const attempts = sessions.map(async (s) => {
    await gate;
    const r = await timed(`${api}/bookings/holds`, {
      method: 'POST',
      headers: { ...json, authorization: `Bearer ${s.token}`, 'idempotency-key': `load-${randomUUID()}` },
      body,
    });
    return { ...r, session: s };
  });
  release();
  const results = await Promise.all(attempts);

  const statusCounts = {};
  const conflictCodes = {};
  const winners = [];
  for (const r of results) {
    holdLatency.push(r.ms);
    statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
    if (r.status === 201) winners.push(r);
    else if (r.status === 409) conflictCodes[r.body?.code ?? 'unknown'] = (conflictCodes[r.body?.code ?? 'unknown'] ?? 0) + 1;
    else unexpected++;
  }

  // What the system itself now says: the vehicle must no longer be offered for that slot.
  const after = await getJson(`${api}/search/vehicles?${new URLSearchParams(trip)}`);
  const stillOffered = after.items.some((i) => i.vehicle.id === vehicle.id);

  let cleanedUp = 0;
  if (!args.keep) {
    for (const w of winners) {
      const c = await timed(`${api}/bookings/${w.body.id}/cancel`, {
        method: 'POST',
        headers: { ...json, authorization: `Bearer ${w.session.token}` },
        body: JSON.stringify({ reason: 'Load test clean-up' }),
      });
      if (c.status >= 200 && c.status < 300) cleanedUp++;
    }
  }

  roundReports.push({
    round,
    vehicle: vehicle.name,
    pickupAt: trip.pickupAt,
    attempts: results.length,
    successes: winners.length,
    conflicts: statusCounts[409] ?? 0,
    statusCounts,
    conflictCodes,
    vehicleStillOfferedAfterwards: stillOffered,
    holdsCancelledAfterwards: cleanedUp,
    passed: winners.length === 1 && (statusCounts[409] ?? 0) === results.length - 1 && !stillOffered,
  });
}

const passed = roundReports.every((r) => r.passed) && unexpected === 0;
finish(
  {
    test: 'hold-contention',
    baseUrl: base,
    environment: environment(),
    config: { users, rounds, route: `${from.name} -> ${to.name}`, expectation: 'exactly one 201 per round, 409 for everyone else' },
    passed,
    doubleBookings: roundReports.reduce((n, r) => n + Math.max(0, r.successes - 1), 0),
    roundsWithNoWinner: roundReports.filter((r) => r.successes === 0).length,
    unexpectedResponses: unexpected,
    holdLatency: latencySummary(holdLatency),
    loginLatency: latencySummary(loginLatency),
    rounds: roundReports,
  },
  passed,
);
