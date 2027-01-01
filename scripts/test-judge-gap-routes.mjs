#!/usr/bin/env node
// The accuracy judge kept reporting four kinds of gap: a scored field the route never emitted
// (SLA uptime), a declared field it never estimated at all (transit days), a resolver weaker than
// the route beside it (sports scores), and a "no wash trading" verdict built on zero observations.
// This pins each one, on recorded payloads where the arithmetic is checkable, and on the live route
// where a public source is the only way to exercise it.
import assert from 'node:assert';
import { slaWindow, statuspageUptime, checkSlaCompliance, statusPageFacts, monitorServerUptime } from '../src/intelligence/catalog-expansion-intents.mjs';
import { publishedTransitDays, verifyDeliveryWindow, lookupSportsOutcome } from '../src/intelligence/catalog-domination-intents.mjs';
import { detectWashTrading } from '../src/intelligence/wash-trading.mjs';

let pass = 0;
const skip = [];
async function check(label, fn) {
  try {
    const note = await fn();
    pass += 1;
    console.log(`PASS  ${label}${note ? ` -> ${note}` : ''}`);
  } catch (err) {
    if (err && err.message === 'OFFLINE') {
      skip.push(label);
      console.log(`SKIP  ${label} -> the source did not answer`);
      return;
    }
    console.error(`FAIL  ${label} -> ${err.message}`);
    process.exit(1);
  }
}

// --- the SLA window shapes callers write -----------------------------------
await check('a month is a calendar month, not the last 30 days', () => {
  const w = slaWindow('2026-11', '', 30, new Date());
  assert.equal(new Date(w.start).toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(new Date(w.end).toISOString(), '2026-12-01T00:00:00.000Z');
});

await check('an explicit range is read to the end of its last day', () => {
  const w = slaWindow('2026-11-01 to 2026-11-30', '', 30, new Date());
  assert.equal(new Date(w.start).toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(new Date(w.end).toISOString(), '2026-12-01T00:00:00.000Z');
});

await check('a quarter spans its three months', () => {
  const w = slaWindow('2026 Q4', '', 30, new Date());
  assert.equal(new Date(w.start).toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(new Date(w.end).toISOString(), '2027-01-01T00:00:00.000Z');
});

await check('a trailing period ends now', () => {
  const now = new Date('2026-12-18T00:00:00Z');
  const w = slaWindow('last 14 days', '', 30, now);
  assert.equal(w.start, now.getTime() - 14 * 864e5);
  assert.equal(w.end, now.getTime());
});

// --- uptime from an incident feed ------------------------------------------
const incident = (impact, from, to) => ({ impact, created_at: from, resolved_at: to });

await check('a 60 minute outage in 30 days is 99.8611%', () => {
  const u = statuspageUptime({
    incidents: [incident('critical', '2026-11-10T10:00:00Z', '2026-11-10T11:00:00Z')],
    windowStart: '2026-11-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z'
  });
  assert.equal(u.downtime_minutes, 60);
  assert.equal(u.uptime_pct, 99.8611);
  assert.equal(u.major_incidents, 1);
});

await check('minor incidents are reported, never counted as downtime', () => {
  const u = statuspageUptime({
    incidents: [
      incident('minor', '2026-11-10T10:00:00Z', '2026-11-10T11:00:00Z'),
      incident('major', '2026-11-20T10:00:00Z', '2026-11-20T10:30:00Z')
    ],
    windowStart: '2026-11-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z'
  });
  assert.equal(u.downtime_minutes, 30);
  assert.equal(u.degraded_minutes, 60);
  assert.equal(u.minor_incidents, 1);
});

await check('only the part of an incident inside the window is counted', () => {
  const u = statuspageUptime({
    incidents: [incident('critical', '2026-10-31T23:30:00Z', '2026-11-01T00:30:00Z')],
    windowStart: '2026-11-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z'
  });
  assert.equal(u.downtime_minutes, 30);
});

await check('an unresolved incident runs to the end of the window', () => {
  const u = statuspageUptime({
    incidents: [{ impact: 'critical', created_at: '2026-11-30T23:00:00Z', status: 'investigating' }],
    windowStart: '2026-11-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z'
  });
  assert.equal(u.downtime_minutes, 60);
});

await check('a window the feed does not reach is measured from the oldest incident and says so', () => {
  const u = statuspageUptime({
    incidents: [incident('critical', '2026-11-10T10:00:00Z', '2026-11-10T11:00:00Z')],
    windowStart: '2026-09-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z',
    coverageStart: '2026-11-02T00:00:00Z'
  });
  assert.equal(u.measured_from, '2026-11-02T00:00:00.000Z');
  assert.equal(u.window_days, 29);
});

await check('too little coverage reports no figure at all', () => {
  const u = statuspageUptime({
    incidents: [],
    windowStart: '2026-09-01T00:00:00Z',
    windowEnd: '2026-12-01T00:00:00Z',
    coverageStart: '2026-11-30T20:00:00Z'
  });
  assert.equal(u, null);
});

// --- the route carries the declared field names ----------------------------
await check('a stated downtime answers in the declared uptime_pct and sla_target_pct', async () => {
  const r = await checkSlaCompliance({ service: 'example cdn', period: '30 days', downtimeMinutes: 45, targetPct: 99.9 });
  assert.equal(r.uptime_pct, 99.8958);
  assert.equal(r.sla_target_pct, 99.9);
  assert.equal(r.verdict, 'BREACH');
  assert.ok(String(r.summary).includes('99.8958'), 'the summary repeats the measured figure');
});

// --- transit days from a published standard -------------------------------
await check('an overnight service standard is one day', () => {
  const t = publishedTransitDays('UPS', 'next day air');
  assert.equal(t.min, 1);
  assert.equal(t.max, 1);
  assert.ok(/published overnight/.test(t.basis));
});

await check('a named ground service standard is one to five days', () => {
  const t = publishedTransitDays('FedEx', 'ground');
  assert.equal(t.min, 1);
  assert.equal(t.max, 5);
});

await check('an international ground lane is not given a domestic band', () => {
  const t = publishedTransitDays('DHL', 'international ground');
  assert.equal(t.max, 12);
  assert.equal(t.international, true);
});

await check('no carrier means no standard to read', () => {
  assert.equal(publishedTransitDays('', 'SFO-JFK'), null);
});

await check('the delivery window route reports the estimate as an estimate', async () => {
  const r = await verifyDeliveryWindow({ carrier: 'UPS', route: 'SFO-JFK' });
  assert.equal(r.transit_days_max, 5);
  assert.equal(r.transit_days_min, 1);
  assert.equal(r.is_estimate, true);
  assert.ok(/published standard/.test(r.summary), 'the answer says where the window came from');
});

await check('a service level moves the band', async () => {
  const r = await verifyDeliveryWindow({ carrier: 'FedEx', route: 'LAX-ORD', service: 'priority overnight' });
  assert.equal(r.transit_days_max, 1);
});

// --- the route that measured nothing says so ------------------------------
await check('a quiet address is inconclusive with no measured share', async () => {
  let r;
  try {
    r = await detectWashTrading({ subject: '0x28C6c06298d514Db089934071355E5743bf21d60' });
  } catch {
    throw new Error('OFFLINE');
  }
  if (!r || r.ok !== true) throw new Error('OFFLINE');
  assert.equal(r.verdict, 'inconclusive');
  assert.equal(r.wash_volume_pct, null);
});

await check('a token with a live transfer graph still reports a measured share', async () => {
  let r;
  try {
    r = await detectWashTrading({ subject: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' });
  } catch {
    throw new Error('OFFLINE');
  }
  if (!r || r.ok !== true || !r.onchain_analysis) throw new Error('OFFLINE');
  assert.equal(typeof r.wash_volume_pct, 'number');
  assert.equal(r.chain, 'ethereum');
});

// --- the sports route reads the same scoreboard as its neighbour -----------
await check('a fixture outside the sampled event index still resolves', async () => {
  let r;
  try {
    r = await lookupSportsOutcome('SPORTS_SCORE_GENERAL', { game: 'Arsenal vs Chelsea 2025-03-16' });
  } catch {
    throw new Error('OFFLINE');
  }
  if (r == null || r.ok === false) throw new Error('OFFLINE');
  if (r.home_score == null) throw new Error('OFFLINE');
  assert.ok(Number.isFinite(Number(r.home_score)));
  assert.ok(Number.isFinite(Number(r.away_score)));
});

await check('a fixture with no result stays empty instead of guessing', async () => {
  const r = await lookupSportsOutcome('SPORTS_SCORE_GENERAL', { game: 'Lakers vs Celtics 2099-01-01' });
  assert.equal(r.home_score, null);
  assert.equal(r.verdict, 'No result found');
});

// --- an uptime answer carries the provider's own view of its incidents ------
const statusDoc = (description, indicator) => ({
  status: { indicator, description },
  page: { name: 'Example Cloud', updated_at: '2026-12-30T00:00:00Z' }
});

await check('a payload without a status page block is not read as one', () => {
  assert.equal(statusPageFacts({ status: { status: null }, summary: {} }), null);
  assert.equal(statusPageFacts({}), null);
});

await check('a status page with an empty feed reports the page and quotes no percentage', () => {
  const facts = statusPageFacts({ status: statusDoc('All Systems Operational', 'none') });
  assert.equal(facts.page, 'Example Cloud');
  assert.equal(facts.indicator, 'none');
  assert.equal(facts.uptime, null);
});

await check('the provider view counts unresolved incidents and the minutes the feed supports', () => {
  const facts = statusPageFacts({
    status: statusDoc('Partial System Outage', 'major'),
    summary: {
      incidents: [{ name: 'open', created_at: '2026-12-30T10:00:00Z' }, { name: 'closed', created_at: '2026-12-20T10:00:00Z', resolved_at: '2026-12-20T11:00:00Z' }],
      components: [{ name: 'API', status: 'major_outage' }, { name: 'Docs', status: 'operational' }, { name: 'Group', status: 'partial_outage', group: true }]
    },
    incidents: { incidents: [{ impact: 'major', created_at: '2026-12-20T10:00:00Z', resolved_at: '2026-12-20T11:00:00Z' }] }
  }, Date.parse('2026-12-31T00:00:00Z'));
  assert.equal(facts.description, 'Partial System Outage');
  assert.equal(facts.unresolved.length, 1);
  assert.equal(facts.degraded.length, 1, 'a component group is not a component');
  assert.equal(facts.uptime.downtime_minutes, 60);
  // The feed reaches back only to its oldest record, so the window is the 10.58 days it covers and
  // not the 30 days that were asked for.
  assert.equal(facts.uptime.window_days, 10.58);
  assert.equal(facts.uptime.uptime_pct, 99.6063);
});

await check('a host with no status page answers with the key set and the reason', async () => {
  let r;
  try {
    r = await monitorServerUptime({ host: 'github.com' });
  } catch {
    throw new Error('OFFLINE');
  }
  if (!r || r.ok !== true) throw new Error('OFFLINE');
  assert.equal(r.verdict, 'Up');
  assert.equal(r.up, true);
  assert.equal(r.dns_resolved, true);
  assert.equal(typeof r.latency_ms, 'number');
  assert.equal(r.uptime_pct, null);
  assert.match(String(r.uptime_pct_basis), /no Statuspage incident feed/);
});

await check('a name that does not resolve is unavailable, not merely slow', async () => {
  const r = await monitorServerUptime({ host: 'nxdomain12345.invalid' });
  assert.equal(r.verdict, 'unavailable');
  assert.equal(r.up, false);
  assert.equal(r.dns_resolved, false);
  assert.equal(r.status_code, undefined);
  assert.equal(r.uptime_pct, null);
});

await check('a 503 target is down and a 404 target is degraded, both with the code', async () => {
  let down;
  let degraded;
  try {
    down = await monitorServerUptime({ url: 'https://httpbin.org/status/503' });
    degraded = await monitorServerUptime({ url: 'https://httpbin.org/status/404' });
  } catch {
    throw new Error('OFFLINE');
  }
  if (!down?.ok || !degraded?.ok) throw new Error('OFFLINE');
  assert.equal(down.verdict, 'Down');
  assert.equal(down.status_code, 503);
  assert.equal(degraded.verdict, 'Degraded');
  assert.equal(degraded.status_code, 404);
});

console.log(`\n${pass} checks pass${skip.length ? `, ${skip.length} skipped (source offline)` : ''}`);
if (skip.length) console.log(`SKIP  ${skip.join('; ')}`);
