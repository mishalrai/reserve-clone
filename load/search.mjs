#!/usr/bin/env node
// Search latency under N concurrent users.
//
//   node load/search.mjs <base-url> [--users 20] [--duration 15] [--warmup 2]
//                        [--from Kathmandu] [--to Pokhara] [--mix ONE_WAY,ROUND_TRIP,SELF_DRIVE,HOURLY,TOUR_PACKAGE]
//
// Each virtual user sends GET /api/v1/search/vehicles back to back (closed loop, no think
// time) for the duration, with pickup dates spread over the next 60 days so requests are not
// identical. Prints one JSON report: p50/p95/p99, throughput, status and error counts.
// Exit code 1 when any request failed or returned a status other than 200.
//
// The API rate limit (300 requests a minute per client) will answer 429 long before this
// finishes, so point it at an instance started with RATE_LIMIT_DISABLED=true — never production.
import { performance } from 'node:perf_hooks';
import { environment, findCity, finish, getJson, intArg, ktmAt, latencySummary, parseArgs, randomInt, timed } from './lib.mjs';

const args = parseArgs(process.argv.slice(2), { users: '20', duration: '15', warmup: '2', from: 'Kathmandu', to: 'Pokhara', mix: 'ONE_WAY,ROUND_TRIP,SELF_DRIVE,HOURLY,TOUR_PACKAGE' });
const users = intArg(args.users, 'users', 1, 2000);
const durationSec = intArg(args.duration, 'duration', 1, 3600);
const warmupSec = intArg(args.warmup, 'warmup', 0, 600);
const base = args.baseUrl;
const api = `${base}/api/v1`;

const from = await findCity(base, args.from);
const to = await findCity(base, args.to);
const plans = await getJson(`${api}/hourly/plans?cityId=${from.id}`);
const packages = await getJson(`${api}/tour-packages?cityId=${from.id}`);

const halfHour = () => [randomInt(5, 20), randomInt(0, 1) * 30];
const builders = {
  ONE_WAY: () => {
    const [h, m] = halfHour();
    return { service: 'ONE_WAY', pickupLocationId: from.id, destinationLocationId: to.id, pickupAt: ktmAt(randomInt(2, 60), h, m) };
  },
  ROUND_TRIP: () => {
    const day = randomInt(2, 60);
    const [h, m] = halfHour();
    return { service: 'ROUND_TRIP', pickupLocationId: from.id, destinationLocationId: to.id, pickupAt: ktmAt(day, h, m), returnAt: ktmAt(day + randomInt(1, 5), h, m) };
  },
  SELF_DRIVE: () => {
    const day = randomInt(2, 60);
    const [h, m] = halfHour();
    return { service: 'SELF_DRIVE', pickupLocationId: from.id, pickupAt: ktmAt(day, h, m), returnAt: ktmAt(day + randomInt(1, 7), h, m) };
  },
  HOURLY: plans.length
    ? () => {
        const [h, m] = halfHour();
        return { service: 'HOURLY', pickupLocationId: from.id, hourlyPlanId: plans[randomInt(0, plans.length - 1)].id, pickupAt: ktmAt(randomInt(2, 60), h, m) };
      }
    : null,
  TOUR_PACKAGE: packages.length
    ? () => {
        const [h, m] = halfHour();
        return { service: 'TOUR_PACKAGE', pickupLocationId: from.id, tourPackageId: packages[randomInt(0, packages.length - 1)].id, pickupAt: ktmAt(randomInt(2, 60), h, m) };
      }
    : null,
};
const mix = String(args.mix).split(',').map((s) => s.trim()).filter(Boolean);
for (const m of mix) if (!(m in builders)) throw new Error(`Unknown service in --mix: ${m}`);
const active = mix.filter((m) => builders[m]);
if (!active.length) throw new Error('Nothing to search for: no service in --mix is available for this city');

const samples = [];
const byService = Object.fromEntries(active.map((m) => [m, []]));
const statusCounts = {};
const errorCounts = {};
let emptyResults = 0;
let measuring = false;

const t0 = performance.now();
const measureFrom = t0 + warmupSec * 1000;
const stopAt = measureFrom + durationSec * 1000;

async function user(index) {
  let n = index;
  while (performance.now() < stopAt) {
    const service = active[n++ % active.length];
    const qs = new URLSearchParams(builders[service]()).toString();
    const r = await timed(`${api}/search/vehicles?${qs}`);
    if (!measuring || performance.now() > stopAt + 50) continue;
    samples.push(r.ms);
    byService[service].push(r.ms);
    const key = String(r.status);
    statusCounts[key] = (statusCounts[key] ?? 0) + 1;
    if (r.status !== 200) {
      const reason = r.status === 0 ? `network:${r.error}` : `${r.status}:${r.body?.code ?? r.body?.message ?? 'error'}`;
      errorCounts[reason] = (errorCounts[reason] ?? 0) + 1;
    } else if (!r.body?.total) emptyResults++;
  }
}

setTimeout(() => (measuring = true), warmupSec * 1000);
if (warmupSec === 0) measuring = true;
await Promise.all(Array.from({ length: users }, (_, i) => user(i)));
const measuredSec = durationSec;

const ok = statusCounts['200'] ?? 0;
const errors = samples.length - ok;
finish(
  {
    test: 'search-latency',
    baseUrl: base,
    environment: environment(),
    config: { users, durationSec, warmupSec, route: `${from.name} -> ${to.name}`, mix: active, model: 'closed loop, no think time' },
    requests: samples.length,
    requestsPerSecond: Math.round((samples.length / measuredSec) * 10) / 10,
    latency: latencySummary(samples),
    latencyByService: Object.fromEntries(Object.entries(byService).map(([k, v]) => [k, latencySummary(v)])),
    statusCounts,
    errors,
    errorCounts,
    emptyResults,
  },
  samples.length > 0 && errors === 0,
);
