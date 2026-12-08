/**
 * Statseeker Network Service Assurance & Contract Intelligence
 *   #44 SLA breaches, recoverable service credits, claim adjudication with evidence
 *   #42 Predictive network reliability (trend detector vs static thresholds)
 *   #39/#40 Business-impact recovery prioritisation (payments, pharmacy Rx, inventory, fulfilment)
 *
 * Telemetry follows the Statseeker RESTful API v2.1 response envelope
 * (data.objects[] of type cdt_device / cdt_port, timeseries fields with formats=vals):
 * https://docs.statseeker.com/v5-5-4/apir12/
 * Fixture data in data/statseeker/ is SIMULATED and labelled as such.
 * Dependency-free. External calls (Telegraph miner weather/storm endpoints) are optional,
 * 4 s timeout each, and recorded as receipts.
 */
import { readFileSync } from 'node:fs';

const DATA_LABEL = 'SIMULATED Statseeker-compatible telemetry';
const API_DOC_URL = 'https://docs.statseeker.com/v5-5-4/apir12/';
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const EXTERNAL_TIMEOUT_MS = 4000;
const DEFAULT_MINER_BASE = 'https://praman-desk-live.vercel.app';
const MODES = ['sla', 'predict', 'prioritise', 'full'];
const BREACH_TYPES = ['availability', 'latency', 'packet_loss'];

// ---------------------------------------------------------------- fixtures
let FIXTURES = null;
function readFixture(name) {
  return JSON.parse(readFileSync(new URL(`../../data/statseeker/${name}`, import.meta.url), 'utf8'));
}
export function loadStatseekerFixtures() {
  if (!FIXTURES) {
    FIXTURES = {
      estate: readFixture('estate.json'),
      contracts: readFixture('contracts.json'),
      records: readFixture('records.json'),
      telemetry: readFixture('telemetry.json')
    };
  }
  return FIXTURES;
}
export function loadTelemetrySpec() {
  return readFixture('telemetry-spec.json');
}

// ---------------------------------------------------------------- helpers
const ms = (iso) => Date.parse(iso);
const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const usd = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
function median(arr) {
  if (!arr.length) return null;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function percentile(arr, p) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
function monthKey(t) { return new Date(t).toISOString().slice(0, 7); }
function monthBounds(key) {
  const [y, m] = key.split('-').map(Number);
  return [Date.UTC(y, m - 1, 1), Date.UTC(y, m, 1)];
}

class InputError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}
function req(cond, message, field) { if (!cond) throw new InputError(message, field); }
function validIso(v) { return typeof v === 'string' && Number.isFinite(Date.parse(v)); }

// ---------------------------------------------------------------- deterministic generator
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
function poisson(rng, lambda) {
  if (!(lambda > 0)) return 0;
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss(rng)));
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k++; p *= rng(); } while (p > L);
  return k - 1;
}
function businessFactor(utcHourTs, utcOffset) {
  const local = (new Date(utcHourTs).getUTCHours() + utcOffset + 24) % 24;
  if (local >= 9 && local < 18) return 1;
  if ((local >= 7 && local < 9) || (local >= 18 && local < 21)) return 0.5;
  return 0;
}

/** Build a Statseeker v2.1-shaped response (cdt_device + cdt_port) from the committed spec. */
export function generateSimulatedTelemetry(spec = loadTelemetrySpec()) {
  const start = ms(spec.start);
  const n = spec.hours;
  const step = spec.intervalSec * 1000;
  const devices = [];
  const ports = [];
  spec.circuits.forEach((c, idx) => {
    const rng = mulberry32((spec.seed * 1000 + idx * 7919) >>> 0);
    const outs = spec.outages.filter((o) => o.circuitId === c.circuitId).map((o) => [ms(o.start), ms(o.end)]);
    const eps = spec.episodes.filter((e) => e.circuitId === c.circuitId);
    const spikes = spec.spikes.filter((s) => s.circuitId === c.circuitId);
    const rtt = []; const lost1 = []; const lost2 = []; const errs = []; const util = [];
    for (let h = 0; h < n; h++) {
      const t0 = start + h * step;
      const t1 = t0 + step;
      const downMin = outs.reduce((s, [a, b]) => s + overlap(t0, t1, a, b), 0) / MIN;
      const d = businessFactor(t0, c.utcOffset);
      const add = { rtt: 0, lost1: 0, InErrors: 0 };
      for (const e of eps) {
        const a = ms(e.start); const b = ms(e.end);
        if (t0 < a || t0 >= b) continue;
        if (e.businessHoursOnly && d < 1) continue;
        const x = (t0 - a) / (b - a);
        const f = e.shape === 'step' ? 1 : (e.k ? (Math.exp(e.k * x) - 1) / (Math.exp(e.k) - 1) : x);
        add[e.metric] += e.to * f;
      }
      for (const s of spikes) if (ms(s.at) === t0) add[s.metric] += s.add;
      // draw every random number unconditionally so the stream stays aligned across hours
      const gR = gauss(rng); const gU = gauss(rng);
      const l1 = poisson(rng, c.lost1PerHour * (1 + 0.5 * d) + add.lost1);
      const l2 = poisson(rng, 0.03 + add.lost1 * 0.1);
      const er = poisson(rng, c.errPerHour + add.InErrors);
      if (downMin >= 60) {
        rtt.push(null); lost1.push(null); lost2.push(null); errs.push(null); util.push(null);
        continue;
      }
      rtt.push(round(Math.max(1, c.rttBaseMs + c.rttDiurnalMs * d + 1.2 * gR + add.rtt), 1));
      lost1.push(l1);
      lost2.push(l2);
      errs.push(er);
      util.push(round(Math.min(100, Math.max(0, c.utilBasePct * (0.4 + 0.6 * d) + 3 * gU)), 1));
    }
    devices.push({
      id: c.deviceId,
      name: c.deviceName,
      ipaddress: c.ipaddress,
      sysLocation: c.sysLocation,
      ping_poll: 'on',
      ping_outage: 60,
      ping_rtt: { vals: rtt },
      ping_lost1: { vals: lost1 },
      ping_lost2: { vals: lost2 },
      ping_state_events: outs.map(([a, b]) => ({ state: 'down', start: iso(a), end: iso(b) }))
    });
    ports.push({
      id: c.portId,
      deviceid: c.deviceId,
      'cdt_device.name': c.deviceName,
      name: c.portName,
      ifAlias: `WAN ${c.circuitId}`,
      ifSpeed: c.ifSpeed,
      InErrors: { vals: errs },
      RxUtil: { vals: util }
    });
  });
  return {
    version: '2.1',
    revision: '12',
    info: 'The Statseeker RESTful API (SIMULATED dataset generated by Praman Desk; not output from a real Statseeker server)',
    simulated: true,
    generator: { seed: spec.seed, spec: 'data/statseeker/telemetry-spec.json', docs: API_DOC_URL },
    query: {
      timefilter: `range = ${iso(start)} to ${iso(start + n * step)}`,
      interval: spec.intervalSec,
      formats: 'vals',
      start: iso(start),
      pingIntervalSec: spec.pingIntervalSec
    },
    data: {
      success: true,
      errmsg: 'ok',
      time: Math.floor((start + n * step) / 1000),
      objects: [
        { type: 'cdt_device', sequence: 0, status: { success: true, errcode: 0 }, data_total: devices.length, data: devices },
        { type: 'cdt_port', sequence: 1, status: { success: true, errcode: 0 }, data_total: ports.length, data: ports }
      ]
    }
  };
}

// ---------------------------------------------------------------- validation & parsing
function parseMaybeJson(v, field) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { throw new InputError(`${field} must be valid JSON`, field); }
}

function parseTelemetry(env) {
  req(env && typeof env === 'object', 'telemetry must be a Statseeker v2.1 response object', 'telemetry');
  const objects = env?.data?.objects;
  req(Array.isArray(objects), 'telemetry.data.objects must be an array (Statseeker v2.1 envelope)', 'telemetry.data.objects');
  const devObj = objects.find((o) => o.type === 'cdt_device');
  const portObj = objects.find((o) => o.type === 'cdt_port');
  req(devObj && Array.isArray(devObj.data), 'telemetry must contain a cdt_device object with a data array', 'telemetry.cdt_device');
  const q = env.query || {};
  req(validIso(q.start), 'telemetry.query.start must be an ISO-8601 timestamp', 'telemetry.query.start');
  const interval = Number(q.interval);
  req(Number.isFinite(interval) && interval >= 60, 'telemetry.query.interval must be a number of seconds >= 60', 'telemetry.query.interval');
  const start = ms(q.start);
  const step = interval * 1000;
  const pingsPerInterval = interval / Number(q.pingIntervalSec || 15);
  let n = null;
  const devices = new Map();
  for (const d of devObj.data) {
    req(d && Number.isFinite(Number(d.id)), 'each cdt_device needs a numeric id', 'cdt_device.id');
    const rtt = d.ping_rtt?.vals;
    req(Array.isArray(rtt), `cdt_device ${d.id}: ping_rtt.vals must be an array`, 'cdt_device.ping_rtt');
    n = n ?? rtt.length;
    req(rtt.length === n, `cdt_device ${d.id}: all timeseries must have ${n} samples`, 'cdt_device.ping_rtt');
    const l1 = d.ping_lost1?.vals || new Array(n).fill(0);
    const l2 = d.ping_lost2?.vals || new Array(n).fill(0);
    req(l1.length === n && l2.length === n, `cdt_device ${d.id}: ping_lost1/ping_lost2 length mismatch`, 'cdt_device.ping_lost');
    const events = (d.ping_state_events || []).map((e) => {
      req(validIso(e.start) && validIso(e.end) && ms(e.end) > ms(e.start), `cdt_device ${d.id}: ping_state_events need ISO start < end`, 'cdt_device.ping_state_events');
      return { start: ms(e.start), end: ms(e.end) };
    });
    devices.set(Number(d.id), { id: Number(d.id), name: d.name, rtt, l1, l2, events });
  }
  const ports = new Map();
  for (const p of portObj?.data || []) {
    const e = p.InErrors?.vals;
    req(Array.isArray(e) && e.length === n, `cdt_port ${p.id}: InErrors.vals must have ${n} samples`, 'cdt_port.InErrors');
    ports.set(Number(p.id), { id: Number(p.id), deviceid: Number(p.deviceid), name: p.name, ifAlias: p.ifAlias, errors: e, util: p.RxUtil?.vals || null });
  }
  return { start, end: start + n * step, step, n, pingsPerInterval, devices, ports };
}

function normaliseContracts(input) {
  const list = Array.isArray(input) ? input : input?.contracts || (input ? [input] : []);
  req(list.length > 0, 'at least one contract is required', 'contract');
  return list.map((c) => {
    req(c && typeof c.contractId === 'string', 'contract.contractId is required', 'contract.contractId');
    req(Number.isFinite(c.availability?.targetPct), `${c.contractId}: availability.targetPct must be a number`, 'contract.availability.targetPct');
    const tiers = c.credits?.availabilityTiers;
    req(Array.isArray(tiers) && tiers.length && tiers.every((t) => Number.isFinite(t.belowPct) && Number.isFinite(t.creditPct)),
      `${c.contractId}: credits.availabilityTiers must be [{belowPct, creditPct}]`, 'contract.credits.availabilityTiers');
    req(Number.isFinite(c.credits?.capPctOfMonthlyFee), `${c.contractId}: credits.capPctOfMonthlyFee must be a number`, 'contract.credits.capPctOfMonthlyFee');
    req(Number.isFinite(c.claims?.filingWindowDays), `${c.contractId}: claims.filingWindowDays must be a number`, 'contract.claims.filingWindowDays');
    return c;
  });
}

function normaliseClaims(list) {
  if (list == null) return [];
  req(Array.isArray(list), 'claims must be an array', 'claims');
  return list.map((c, i) => {
    req(c && typeof c.claimId === 'string', `claims[${i}].claimId is required`, 'claims.claimId');
    req(typeof c.circuitId === 'string', `${c.claimId}: circuitId is required`, 'claims.circuitId');
    req(/^\d{4}-\d{2}$/.test(String(c.period || '')), `${c.claimId}: period must be YYYY-MM`, 'claims.period');
    req(BREACH_TYPES.includes(c.breach), `${c.claimId}: breach must be one of ${BREACH_TYPES.join(', ')}`, 'claims.breach');
    req(validIso(c.filedAt), `${c.claimId}: filedAt must be an ISO-8601 timestamp`, 'claims.filedAt');
    req(Number.isFinite(Number(c.claimedCreditUsd)) && Number(c.claimedCreditUsd) >= 0, `${c.claimId}: claimedCreditUsd must be a non-negative number`, 'claims.claimedCreditUsd');
    if (c.breach === 'availability') {
      req(c.claimedOutage && validIso(c.claimedOutage.start) && validIso(c.claimedOutage.end) && ms(c.claimedOutage.end) > ms(c.claimedOutage.start),
        `${c.claimId}: availability claims need claimedOutage {start, end} with start < end`, 'claims.claimedOutage');
    }
    return c;
  });
}

function normaliseRecords(list, field, idKey) {
  if (list == null) return [];
  req(Array.isArray(list), `${field} must be an array`, field);
  for (const r of list) {
    req(r && typeof r[idKey] === 'string', `${field}: each record needs ${idKey}`, `${field}.${idKey}`);
    req(validIso(r.start) && validIso(r.end), `${field} ${r[idKey]}: start and end must be ISO-8601`, `${field}.start`);
  }
  return list;
}

// ---------------------------------------------------------------- circuit series
function buildCircuitSeries(tel, circuit) {
  const dev = tel.devices.get(Number(circuit.deviceId));
  if (!dev) return null;
  const port = tel.ports.get(Number(circuit.portId)) || [...tel.ports.values()].find((p) => p.deviceid === dev.id) || null;
  const downMin = new Array(tel.n).fill(0);
  for (const e of dev.events) {
    const h0 = Math.max(0, Math.floor((e.start - tel.start) / tel.step));
    const h1 = Math.min(tel.n - 1, Math.floor((e.end - 1 - tel.start) / tel.step));
    for (let h = h0; h <= h1; h++) {
      const t0 = tel.start + h * tel.step;
      downMin[h] += overlap(t0, t0 + tel.step, e.start, e.end) / MIN;
    }
  }
  const loss = dev.rtt.map((_, h) => {
    const a = dev.l1[h]; const b = dev.l2[h];
    if (a == null) return null;
    return ((Number(a) + 2 * Number(b || 0)) / tel.pingsPerInterval) * 100;
  });
  return { dev, port, downMin, rtt: dev.rtt, loss, errors: port ? port.errors : new Array(tel.n).fill(null) };
}

// ---------------------------------------------------------------- exclusions & segments
function exclusionWindows(circuit, contract, incidents, maintenance) {
  const out = [];
  const ex = contract.exclusions || {};
  const minNotice = ex.scheduledMaintenance?.minNoticeHours ?? 0;
  const noticeIssues = [];
  for (const m of maintenance) {
    if (!(m.circuitIds || [m.circuitId]).includes(circuit.circuitId)) continue;
    const noticeH = m.notifiedAt ? (ms(m.start) - ms(m.notifiedAt)) / HOUR : -Infinity;
    if (noticeH >= minNotice) {
      out.push({ start: ms(m.start), end: ms(m.end), cls: 'EXCLUDED_SCHEDULED_MAINTENANCE', recordId: m.maintenanceId, clause: ex.scheduledMaintenance?.clause, note: `notified ${iso(ms(m.notifiedAt))}, ${round(noticeH, 1)} h ahead (minimum ${minNotice} h)`, source: m.source });
    } else {
      noticeIssues.push({ recordId: m.maintenanceId, noticeHours: round(noticeH, 1), requiredHours: minNotice, start: m.start, end: m.end });
    }
  }
  for (const inc of incidents) {
    if (inc.circuitId !== circuit.circuitId) continue;
    if (inc.cause === 'customer_caused') {
      out.push({ start: ms(inc.start), end: ms(inc.end), cls: 'EXCLUDED_CUSTOMER_CAUSED', recordId: inc.incidentId, clause: ex.customerCaused?.clause, note: inc.description, source: inc.source });
    } else if (inc.cause === 'force_majeure') {
      const needNotice = ex.forceMajeure?.requiresCarrierNotice;
      if (!needNotice || inc.carrierNoticeRef) {
        out.push({ start: ms(inc.start), end: ms(inc.end), cls: 'EXCLUDED_FORCE_MAJEURE', recordId: inc.incidentId, clause: ex.forceMajeure?.clause, note: `${inc.description}; carrier notice ${inc.carrierNoticeRef || 'n/a'}`, source: inc.source });
      }
    }
  }
  return { windows: out, noticeIssues };
}

/** Split [a,b) into segments classified as COUNTED or by the first matching exclusion window. */
function classify(a, b, windows) {
  const cuts = new Set([a, b]);
  for (const w of windows) {
    if (w.start > a && w.start < b) cuts.add(w.start);
    if (w.end > a && w.end < b) cuts.add(w.end);
  }
  const pts = [...cuts].sort((x, y) => x - y);
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i]; const e = pts[i + 1];
    const w = windows.find((x) => x.start <= s && x.end >= e);
    const prev = segs[segs.length - 1];
    if (prev && prev.end === s && prev.cls === (w ? w.cls : 'COUNTED') && prev.recordId === (w ? w.recordId : null)) {
      prev.end = e;
    } else {
      segs.push({ start: s, end: e, cls: w ? w.cls : 'COUNTED', recordId: w ? w.recordId : null, clause: w?.clause || null, note: w?.note || null });
    }
  }
  return segs;
}

function linkedIncident(incidents, circuitId, s, e) {
  let best = null; let bestOv = 0;
  for (const inc of incidents) {
    if (inc.circuitId !== circuitId) continue;
    const ov = overlap(s, e, ms(inc.start), ms(inc.end));
    if (ov > bestOv) { bestOv = ov; best = inc; }
  }
  return best;
}

// ---------------------------------------------------------------- monthly SLA
function computeMonthlySla(tel, circuit, contract, series, excl, incidents) {
  const months = [];
  for (let t = Date.UTC(new Date(tel.start).getUTCFullYear(), new Date(tel.start).getUTCMonth(), 1); t < tel.end; ) {
    const key = monthKey(t);
    const [m0, m1] = monthBounds(key);
    const a = Math.max(m0, tel.start); const b = Math.min(m1, tel.end);
    if (b > a) months.push({ key, a, b, monthEnd: m1 });
    t = m1;
  }
  return months.map(({ key, a, b, monthEnd }) => {
    const totalMin = (b - a) / MIN;
    const segments = [];
    for (const e of series.dev.events) {
      const s = Math.max(e.start, a); const f = Math.min(e.end, b);
      if (f <= s) continue;
      for (const seg of classify(s, f, excl.windows)) {
        const inc = linkedIncident(incidents, circuit.circuitId, seg.start, seg.end);
        segments.push({ ...seg, minutes: (seg.end - seg.start) / MIN, incidentId: inc?.incidentId || null, cause: inc?.cause || 'unrecorded' });
      }
    }
    const counted = segments.filter((s) => s.cls === 'COUNTED').reduce((x, s) => x + s.minutes, 0);
    const excluded = segments.filter((s) => s.cls !== 'COUNTED').reduce((x, s) => x + s.minutes, 0);
    const availabilityPct = 100 * (1 - counted / (totalMin - excluded));
    // latency & loss over clean hours: no down minutes and no overlap with an excludable window
    const rtts = []; const losses = [];
    for (let h = 0; h < tel.n; h++) {
      const t0 = tel.start + h * tel.step; const t1 = t0 + tel.step;
      if (t0 < a || t1 > b) continue;
      if (series.downMin[h] > 0) continue;
      if (excl.windows.some((w) => overlap(t0, t1, w.start, w.end) > 0)) continue;
      if (series.rtt[h] != null) rtts.push(Number(series.rtt[h]));
      if (series.loss[h] != null) losses.push(series.loss[h]);
    }
    const p95 = percentile(rtts, 95);
    const meanLoss = losses.length ? losses.reduce((x, y) => x + y, 0) / losses.length : null;
    const cr = contract.credits;
    const tiers = [...cr.availabilityTiers].sort((x, y) => x.belowPct - y.belowPct);
    const tier = tiers.find((t) => availabilityPct < t.belowPct) || null;
    const availCreditPct = tier ? tier.creditPct : 0;
    const latencyBreach = contract.latency && p95 != null && p95 > contract.latency.p95MaxMs;
    const lossBreach = contract.packetLoss && meanLoss != null && meanLoss > contract.packetLoss.maxPct;
    const fee = Number(circuit.monthlyFeeUsd);
    let capLeft = cr.capPctOfMonthlyFee;
    const take = (pct) => { const v = Math.min(pct, capLeft); capLeft -= v; return v; };
    const pctAvail = take(availCreditPct);
    const pctLat = take(latencyBreach ? cr.latencyCreditPct || 0 : 0);
    const pctLoss = take(lossBreach ? cr.packetLossCreditPct || 0 : 0);
    const countedSegs = segments.filter((s) => s.cls === 'COUNTED');
    const lastCountedEnd = countedSegs.length ? Math.max(...countedSegs.map((s) => s.end)) : null;
    const windowMs = contract.claims.filingWindowDays * DAY;
    return {
      period: key,
      measuredMinutes: totalMin,
      downMinutesTotal: round(counted + excluded, 1),
      excludedMinutes: round(excluded, 1),
      countedDownMinutes: round(counted, 1),
      availabilityPct: round(availabilityPct, 4),
      availabilityTargetPct: contract.availability.targetPct,
      availabilityTier: tier ? `below ${tier.belowPct}% -> ${tier.creditPct}%` : null,
      latencyP95Ms: round(p95, 1),
      latencyMaxMs: contract.latency?.p95MaxMs ?? null,
      packetLossPct: round(meanLoss, 3),
      packetLossMaxPct: contract.packetLoss?.maxPct ?? null,
      cleanHoursSampled: rtts.length,
      breaches: {
        availability: availCreditPct > 0,
        latency: Boolean(latencyBreach),
        packet_loss: Boolean(lossBreach)
      },
      credits: {
        availability: { pct: pctAvail, usd: round((fee * pctAvail) / 100), clause: contract.availability.clause, deadline: lastCountedEnd ? iso(lastCountedEnd + windowMs) : null },
        latency: { pct: pctLat, usd: round((fee * pctLat) / 100), clause: contract.latency?.clause, deadline: iso(monthEnd + windowMs) },
        packet_loss: { pct: pctLoss, usd: round((fee * pctLoss) / 100), clause: contract.packetLoss?.clause, deadline: iso(monthEnd + windowMs) }
      },
      totalCreditUsd: round((fee * (pctAvail + pctLat + pctLoss)) / 100),
      capPct: cr.capPctOfMonthlyFee,
      capApplied: capLeft === 0 && availCreditPct + (latencyBreach ? cr.latencyCreditPct : 0) + (lossBreach ? cr.packetLossCreditPct : 0) > cr.capPctOfMonthlyFee,
      segments: segments.map((s) => ({ start: iso(s.start), end: iso(s.end), minutes: round(s.minutes, 1), classification: s.cls, exclusionRecord: s.recordId, clause: s.clause, incidentId: s.incidentId, cause: s.cause }))
    };
  });
}

// ---------------------------------------------------------------- claim adjudication
function adjudicateClaim(claim, ctx) {
  const { circuits, contractsById, slaIndex, excls, carriersById, tel } = ctx;
  const circuit = circuits.find((c) => c.circuitId === claim.circuitId);
  const base = { claimId: claim.claimId, circuitId: claim.circuitId, period: claim.period, breach: claim.breach, claimedCreditUsd: round(Number(claim.claimedCreditUsd)), filedAt: claim.filedAt };
  if (!circuit) return { ...base, verdict: 'INVALID', reasonCode: 'UNKNOWN_CIRCUIT', reason: `Circuit ${claim.circuitId} is not in the monitored estate.`, approvedCreditUsd: 0, evidence: [] };
  const contract = contractsById.get(circuit.contractId);
  const carrier = carriersById.get(circuit.carrierId);
  if (claim.contractId && claim.contractId !== circuit.contractId) {
    return { ...base, verdict: 'INVALID', reasonCode: 'WRONG_CONTRACT', reason: `Circuit ${circuit.circuitId} is governed by ${circuit.contractId}, not ${claim.contractId}.`, approvedCreditUsd: 0, evidence: [] };
  }
  const sla = slaIndex.get(`${circuit.circuitId}|${claim.period}`);
  if (!sla) return { ...base, verdict: 'INVALID', reasonCode: 'NO_TELEMETRY', reason: `No telemetry covers ${claim.period} for ${circuit.circuitId}.`, approvedCreditUsd: 0, evidence: [] };
  const windowDays = contract.claims.filingWindowDays;
  const fee = Number(circuit.monthlyFeeUsd);
  const evidence = [];
  const src = `statseeker:cdt_device/${circuit.deviceId}`;
  let deadline;
  let claimedCounted = 0; let claimedExcluded = 0; const exclusionIds = new Set(); const exclusionClasses = new Set();
  if (claim.breach === 'availability') {
    const a = ms(claim.claimedOutage.start); const b = ms(claim.claimedOutage.end);
    deadline = b + windowDays * DAY;
    const ex = excls.get(circuit.circuitId);
    const downs = ctx.seriesById.get(circuit.circuitId).dev.events.map((e) => [Math.max(e.start, a), Math.min(e.end, b)]).filter(([s, e]) => e > s);
    let observed = 0;
    for (const [s, e] of downs) {
      for (const seg of classify(s, e, ex.windows)) {
        const minutes = (seg.end - seg.start) / MIN;
        observed += minutes;
        const inc = linkedIncident(ctx.incidents, circuit.circuitId, seg.start, seg.end);
        if (seg.cls === 'COUNTED') claimedCounted += minutes; else { claimedExcluded += minutes; exclusionIds.add(seg.recordId); exclusionClasses.add(seg.cls); }
        evidence.push({ start: iso(seg.start), end: iso(seg.end), minutes: round(minutes, 1), classification: seg.cls, sources: [src + ' ping_state', inc ? `incident:${inc.incidentId}` : null, seg.recordId && !String(seg.recordId).startsWith('INC') ? `maintenance:${seg.recordId}` : null].filter(Boolean), clause: seg.clause, note: seg.note || (inc ? `${inc.incidentId}: ${inc.description} (${inc.cause})` : null) });
      }
    }
    const claimedWindowMin = (b - a) / MIN;
    if (claimedWindowMin - observed > 0.5) {
      evidence.push({ start: iso(a), end: iso(b), minutes: round(claimedWindowMin - observed, 1), classification: 'NOT_OBSERVED_DOWN', sources: [src + ' ping_state'], clause: null, note: 'Claimed minutes during which Statseeker recorded the circuit up' });
    }
  } else {
    deadline = monthBounds(claim.period)[1] + windowDays * DAY;
    if (claim.breach === 'latency') {
      evidence.push({ start: `${claim.period}-01T00:00:00Z`, end: iso(monthBounds(claim.period)[1]), minutes: null, classification: sla.breaches.latency ? 'THRESHOLD_EXCEEDED' : 'WITHIN_THRESHOLD', sources: [src + ' ping_rtt (formats=vals, interval=3600)'], clause: contract.latency.clause, note: `p95 of ${sla.cleanHoursSampled} clean hourly ping_rtt samples = ${sla.latencyP95Ms} ms vs ${sla.latencyMaxMs} ms limit` });
    } else {
      evidence.push({ start: `${claim.period}-01T00:00:00Z`, end: iso(monthBounds(claim.period)[1]), minutes: null, classification: sla.breaches.packet_loss ? 'THRESHOLD_EXCEEDED' : 'WITHIN_THRESHOLD', sources: [src + ' ping_lost1/ping_lost2'], clause: contract.packetLoss.clause, note: `mean ping loss ${sla.packetLossPct}% vs ${sla.packetLossMaxPct}% limit` });
    }
  }
  const credit = sla.credits[claim.breach];
  const entitledUsd = credit.usd || 0;
  const claimed = Number(claim.claimedCreditUsd);
  const filed = ms(claim.filedAt);
  const contractRef = `${contract.contractId} ${credit.clause} and ${contract.credits.clause}`;
  const out = { ...base, carrier: carrier?.name || circuit.carrierId, contractId: contract.contractId, measured: { availabilityPct: sla.availabilityPct, countedDownMinutes: sla.countedDownMinutes, excludedMinutes: sla.excludedMinutes, latencyP95Ms: sla.latencyP95Ms, packetLossPct: sla.packetLossPct }, claimedMinutes: claim.claimedMinutes ?? null, countedClaimedMinutes: round(claimedCounted, 1), excludedClaimedMinutes: round(claimedExcluded, 1), entitledCreditUsd: entitledUsd, filingDeadline: iso(deadline), evidence };
  if (filed > deadline) {
    const lateH = (filed - deadline) / HOUR;
    return { ...out, verdict: 'INVALID', reasonCode: 'LATE_FILING', approvedCreditUsd: 0, forfeitedCreditUsd: entitledUsd,
      reason: `Filed ${iso(filed)}, ${round(lateH, 1)} h after the ${contract.claims.clause} deadline of ${iso(deadline)} (${windowDays} days after ${claim.breach === 'availability' ? 'outage end' : 'month end'}). The underlying breach was real (${sla.availabilityPct}% vs ${sla.availabilityTargetPct}%) but the ${usd(entitledUsd)} credit is forfeited.`,
      recommendation: `Withdraw ${claim.claimId}. Add a filing reminder at outage end + ${windowDays - 5} days so future credits are not lost.` };
  }
  if (entitledUsd <= 0) {
    if (claim.breach === 'availability' && claimedCounted === 0 && claimedExcluded > 0) {
      const cls = [...exclusionClasses][0];
      const w = excls.get(circuit.circuitId).windows.find((x) => exclusionIds.has(x.recordId));
      const label = cls === 'EXCLUDED_SCHEDULED_MAINTENANCE' ? 'scheduled maintenance' : cls === 'EXCLUDED_CUSTOMER_CAUSED' ? 'a customer-caused incident' : 'a force-majeure event';
      return { ...out, verdict: 'INVALID', reasonCode: cls.replace('EXCLUDED_', ''), approvedCreditUsd: 0,
        reason: `All ${round(claimedExcluded, 0)} claimed outage minutes fall inside ${label} ${[...exclusionIds].join(', ')} (${w?.note}), excluded under ${contract.contractId} ${w?.clause}. Measured availability after exclusions is ${sla.availabilityPct}%, which meets the ${sla.availabilityTargetPct}% target.`,
        recommendation: `Withdraw ${claim.claimId}; ${[...exclusionIds].join(', ')} is a valid exclusion under ${w?.clause}.` };
    }
    const what = claim.breach === 'availability' ? `availability ${sla.availabilityPct}% meets the ${sla.availabilityTargetPct}% target` : claim.breach === 'latency' ? `p95 latency ${sla.latencyP95Ms} ms is within ${sla.latencyMaxMs} ms` : `packet loss ${sla.packetLossPct}% is within ${sla.packetLossMaxPct}%`;
    return { ...out, verdict: 'INVALID', reasonCode: 'NO_SLA_BREACH', approvedCreditUsd: 0,
      reason: `No credit is due: measured ${what} for ${claim.period}${claimedCounted ? ` (${round(claimedCounted, 0)} counted outage minutes)` : ''}.`,
      recommendation: `Withdraw ${claim.claimId}; the outage is real but below the ${contract.contractId} ${contract.availability.clause} credit threshold.` };
  }
  if (claimed > entitledUsd + 0.005) {
    const parts = [];
    if (claimedExcluded > 0) parts.push(`${round(claimedExcluded, 0)} of the ${round(claimedCounted + claimedExcluded, 0)} claimed minutes are excluded (${[...exclusionIds].join(', ')}, ${[...exclusionClasses].map((c) => c.replace('EXCLUDED_', '').toLowerCase().replace(/_/g, '-')).join(', ')})`);
    parts.push(`measured availability is ${sla.availabilityPct}%, which earns ${credit.pct}% of the ${usd(fee)} monthly fee (${contract.contractId} ${contract.credits.clause}), not the ${claim.claimedCreditPct ?? round((claimed / fee) * 100, 1)}% claimed`);
    return { ...out, verdict: 'PARTIALLY_VALID', reasonCode: 'OVER_CLAIMED', approvedCreditUsd: entitledUsd, rejectedCreditUsd: round(claimed - entitledUsd),
      reason: `Over-claimed: ${parts.join('; ')}.`,
      recommendation: `Amend ${claim.claimId} to ${usd(entitledUsd)} with ${carrier?.name || circuit.carrierId}, citing ${contractRef}; drop the remaining ${usd(claimed - entitledUsd)}.` };
  }
  return { ...out, verdict: 'VALID', reasonCode: 'SUPPORTED', approvedCreditUsd: round(claimed),
    reason: claim.breach === 'availability'
      ? `${round(claimedCounted, 0)} counted outage minutes (no exclusion applies) put ${claim.period} availability at ${sla.availabilityPct}% against ${sla.availabilityTargetPct}%, earning ${credit.pct}% of ${usd(fee)} under ${contract.contractId} ${contract.credits.clause}. Filed before the ${iso(deadline)} deadline.`
      : `${claim.breach === 'latency' ? `p95 latency ${sla.latencyP95Ms} ms exceeded the ${sla.latencyMaxMs} ms limit` : `packet loss ${sla.packetLossPct}% exceeded ${sla.packetLossMaxPct}%`} in ${claim.period}, earning ${credit.pct}% of ${usd(fee)}. Filed before the ${iso(deadline)} deadline.`,
    recommendation: `Pursue ${claim.claimId} for ${usd(claimed)} with ${carrier?.name || circuit.carrierId}, citing ${contractRef}.` };
}

/**
 * #44: measured SLA per circuit and month, breaches, recoverable credit, claim adjudication.
 * Accepts `contract` (object or array) or `contracts`.
 */
export function assessServiceAssurance({ contract, contracts, telemetry, incidents, maintenance, claims, circuits, carriers, asOf } = {}) {
  const fx = loadStatseekerFixtures();
  const tel = telemetry && telemetry.__parsed ? telemetry.__parsed : parseTelemetry(telemetry || fx.telemetry);
  const contractList = normaliseContracts(contract ?? contracts ?? fx.contracts);
  const contractsById = new Map(contractList.map((c) => [c.contractId, c]));
  const circuitList = circuits || fx.estate.circuits;
  req(Array.isArray(circuitList) && circuitList.length, 'circuits must be a non-empty array', 'circuits');
  const carriersById = new Map((carriers || fx.estate.carriers).map((c) => [c.carrierId, c]));
  const inc = normaliseRecords(incidents ?? fx.records.incidents, 'incidents', 'incidentId');
  const mnt = normaliseRecords(maintenance ?? fx.records.maintenance, 'maintenance', 'maintenanceId');
  const clm = normaliseClaims(claims ?? fx.records.claims);
  const asOfMs = ms(asOf || fx.records.assessmentAsOf);
  req(Number.isFinite(asOfMs), 'asOf must be an ISO-8601 timestamp', 'asOf');

  const circuitResults = [];
  const slaIndex = new Map();
  const excls = new Map();
  const seriesById = new Map();
  const skipped = [];
  for (const c of circuitList) {
    const k = contractsById.get(c.contractId);
    if (!k) { skipped.push({ circuitId: c.circuitId, reason: `contract ${c.contractId} not supplied` }); continue; }
    const series = buildCircuitSeries(tel, c);
    if (!series) { skipped.push({ circuitId: c.circuitId, reason: `cdt_device ${c.deviceId} not in telemetry` }); continue; }
    const ex = exclusionWindows(c, k, inc, mnt);
    excls.set(c.circuitId, ex);
    seriesById.set(c.circuitId, series);
    const months = computeMonthlySla(tel, c, k, series, ex, inc);
    for (const m of months) slaIndex.set(`${c.circuitId}|${m.period}`, m);
    circuitResults.push({ circuitId: c.circuitId, siteId: c.siteId, carrierId: c.carrierId, contractId: c.contractId, monthlyFeeUsd: c.monthlyFeeUsd, maintenanceNoticeIssues: ex.noticeIssues, months });
  }
  const ctx = { circuits: circuitList, contractsById, slaIndex, excls, carriersById, tel, seriesById, incidents: inc };
  const adjudications = clm.map((cl) => adjudicateClaim(cl, ctx));

  // recoverable credit across the estate, cross-referenced with claims
  const recoverable = [];
  for (const cr of circuitResults) {
    const k = contractsById.get(cr.contractId);
    const carrier = carriersById.get(cr.carrierId);
    for (const m of cr.months) {
      for (const type of BREACH_TYPES) {
        const credit = m.credits[type];
        if (!(credit.usd > 0)) continue;
        const claim = adjudications.find((a) => a.circuitId === cr.circuitId && a.period === m.period && a.breach === type);
        const deadlineMs = credit.deadline ? ms(credit.deadline) : null;
        let status; let recommendation;
        if (claim && (claim.verdict === 'VALID' || claim.verdict === 'PARTIALLY_VALID')) {
          status = 'CLAIMED';
          recommendation = claim.recommendation;
        } else if (deadlineMs != null && deadlineMs < asOfMs) {
          status = 'FORFEITED';
          recommendation = `Deadline ${credit.deadline} passed${claim ? ` (claim ${claim.claimId} was ${claim.reasonCode.toLowerCase().replace(/_/g, ' ')})` : ''}; ${usd(credit.usd)} cannot be recovered.`;
        } else {
          status = 'RECOVERABLE_UNCLAIMED';
          recommendation = `File claim for ${usd(credit.usd)} with ${carrier?.name || cr.carrierId} (${carrier?.claimsEmail || 'carrier claims desk'}) citing ${k.contractId} ${credit.clause} and ${k.credits.clause} before ${credit.deadline}.`;
        }
        recoverable.push({ circuitId: cr.circuitId, period: m.period, breach: type, creditUsd: credit.usd, creditPct: credit.pct, deadline: credit.deadline, status, claimId: claim?.claimId || null, recommendation,
          measured: type === 'availability' ? `${m.availabilityPct}% vs ${m.availabilityTargetPct}% (${m.countedDownMinutes} counted min)` : type === 'latency' ? `p95 ${m.latencyP95Ms} ms vs ${m.latencyMaxMs} ms` : `${m.packetLossPct}% vs ${m.packetLossMaxPct}%` });
      }
    }
  }
  const sum = (arr, f) => round(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0));
  const totals = {
    circuitsAssessed: circuitResults.length,
    circuitMonthsInBreach: circuitResults.reduce((s, c) => s + c.months.filter((m) => m.breaches.availability || m.breaches.latency || m.breaches.packet_loss).length, 0),
    claims: adjudications.length,
    valid: adjudications.filter((a) => a.verdict === 'VALID').length,
    partiallyValid: adjudications.filter((a) => a.verdict === 'PARTIALLY_VALID').length,
    invalid: adjudications.filter((a) => a.verdict === 'INVALID').length,
    claimedUsd: sum(adjudications, (a) => a.claimedCreditUsd),
    approvedUsd: sum(adjudications, (a) => a.approvedCreditUsd),
    rejectedUsd: round(sum(adjudications, (a) => a.claimedCreditUsd) - sum(adjudications, (a) => a.approvedCreditUsd)),
    recoverableUnclaimedUsd: sum(recoverable.filter((r) => r.status === 'RECOVERABLE_UNCLAIMED'), (r) => r.creditUsd),
    forfeitedUsd: sum(recoverable.filter((r) => r.status === 'FORFEITED'), (r) => r.creditUsd),
    totalEntitledUsd: sum(recoverable, (r) => r.creditUsd)
  };
  totals.recoverableNowUsd = round(totals.approvedUsd + totals.recoverableUnclaimedUsd);
  return { asOf: iso(asOfMs), telemetryWindow: { start: iso(tel.start), end: iso(tel.end), intervalSec: tel.step / 1000 }, totals, claims: adjudications, recoverableCredits: recoverable, circuits: circuitResults, skipped };
}

// ---------------------------------------------------------------- #42 predictive reliability
const PREDICT_CFG = {
  horizonHours: 120,
  dedupeHours: 72,
  zThreshold: 4,
  sustainHours: 3,
  recentHours: 6,
  baselineDays: 7,
  floors: { errors: 3, loss: 0.15, rtt: 2 },
  staticThresholds: { errors: 500, loss: 2, rtt: 100 }
};

function cleanMask(tel, series, maintWindows) {
  return series.rtt.map((_, h) => {
    const t0 = tel.start + h * tel.step;
    if (series.downMin[h] > 0) return false;
    if (maintWindows.some((w) => overlap(t0, t0 + tel.step, w[0], w[1]) > 0)) return false;
    return true;
  });
}

function trendAlerts(tel, circuitId, series, mask) {
  const cfg = PREDICT_CFG;
  const metrics = { errors: series.errors, loss: series.loss, rtt: series.rtt };
  const n = tel.n;
  const perMetric = {};
  for (const [name, X] of Object.entries(metrics)) {
    const val = (h) => (mask[h] && X[h] != null ? Number(X[h]) : null);
    // seasonal (same hour-of-day) causal baseline -> residual
    const R = new Array(n).fill(null);
    for (let h = 0; h < n; h++) {
      const v = val(h);
      if (v == null) continue;
      const prev = [];
      for (let k = 1; k <= cfg.baselineDays; k++) { const u = h - 24 * k; if (u >= 0) { const pv = val(u); if (pv != null) prev.push(pv); } }
      if (prev.length < 3) continue;
      R[h] = v - median(prev);
    }
    const RM = new Array(n).fill(null);
    const Z = new Array(n).fill(null);
    for (let t = 0; t < n; t++) {
      if (R[t] == null) continue;
      const recent = [];
      for (let u = t; u > t - cfg.recentHours && u >= 0; u--) if (R[u] != null) recent.push(R[u]);
      if (recent.length < 4) continue;
      const hist = [];
      for (let u = t - 24 * cfg.baselineDays; u < t - 24; u++) if (u >= 0 && R[u] != null) hist.push(R[u]);
      if (hist.length < 48) continue;
      const med = median(hist);
      const mad = median(hist.map((x) => Math.abs(x - med)));
      const scale = 1.4826 * mad + cfg.floors[name];
      RM[t] = median(recent);
      Z[t] = (RM[t] - med) / scale;
    }
    perMetric[name] = { RM, Z };
  }
  const alerts = [];
  let streak = 0; let last = -Infinity;
  for (let t = 0; t < n; t++) {
    let hit = null;
    for (const [name, { RM, Z }] of Object.entries(perMetric)) {
      if (Z[t] == null || Z[t] < cfg.zThreshold) continue;
      const prior = t >= 12 ? RM[t - 12] : null;
      if (prior != null && RM[t] <= prior) continue;
      if (!hit || Z[t] > hit.z) hit = { metric: name, z: Z[t], residual: RM[t] };
    }
    streak = hit ? streak + 1 : (mask[t] ? 0 : streak);
    if (hit && streak >= cfg.sustainHours) {
      const at = tel.start + (t + 1) * tel.step; // alert issued when the hour's poll completes
      if (at - last >= cfg.dedupeHours * HOUR) {
        alerts.push({ circuitId, at, metric: hit.metric, z: round(hit.z, 1), residual: round(hit.residual, 2), method: 'trend' });
        last = at;
      }
    }
  }
  return alerts;
}

function staticAlerts(tel, circuitId, series, mask) {
  const th = PREDICT_CFG.staticThresholds;
  const alerts = [];
  let last = -Infinity;
  for (let t = 0; t < tel.n; t++) {
    if (!mask[t]) continue;
    const e = series.errors[t]; const l = series.loss[t]; const r = series.rtt[t];
    let metric = null; let value = null;
    if (e != null && e > th.errors) { metric = 'errors'; value = e; } else if (l != null && l > th.loss) { metric = 'loss'; value = round(l, 2); } else if (r != null && r > th.rtt) { metric = 'rtt'; value = r; }
    if (!metric) continue;
    const at = tel.start + (t + 1) * tel.step;
    if (at - last >= PREDICT_CFG.dedupeHours * HOUR) { alerts.push({ circuitId, at, metric, value, method: 'static' }); last = at; }
  }
  return alerts;
}

function scoreAlerts(alerts, failures) {
  const H = PREDICT_CFG.horizonHours * HOUR;
  const perFailure = failures.map((f) => {
    const hits = alerts.filter((a) => a.circuitId === f.circuitId && a.at < f.start && a.at >= f.start - H);
    const first = hits.length ? Math.min(...hits.map((a) => a.at)) : null;
    return { incidentId: f.incidentId, circuitId: f.circuitId, failureStart: iso(f.start), cause: f.cause, detected: first != null, firstAlert: first != null ? iso(first) : null, warningHours: first != null ? round((f.start - first) / HOUR, 1) : null };
  });
  const falseAlarms = alerts.filter((a) => !failures.some((f) => f.circuitId === a.circuitId && a.at < f.start && a.at >= f.start - H));
  const detected = perFailure.filter((p) => p.detected);
  const warn = detected.map((p) => p.warningHours);
  return {
    failures: failures.length,
    detected: detected.length,
    missed: failures.length - detected.length,
    falseAlarms: falseAlarms.length,
    alertsRaised: alerts.length,
    recall: failures.length ? round(detected.length / failures.length, 3) : null,
    precision: alerts.length ? round((alerts.length - falseAlarms.length) / alerts.length, 3) : null,
    meanWarningHours: warn.length ? round(warn.reduce((a, b) => a + b, 0) / warn.length, 1) : null,
    medianWarningHours: warn.length ? round(median(warn), 1) : null,
    perFailure,
    falseAlarmDetail: falseAlarms.map((a) => ({ circuitId: a.circuitId, at: iso(a.at), metric: a.metric, value: a.value ?? a.residual }))
  };
}

/** #42: trend-based early warning vs static thresholds, scored against time-separated incident records. */
export function predictReliability({ telemetry, circuits, incidents, maintenance } = {}) {
  const fx = loadStatseekerFixtures();
  const tel = telemetry && telemetry.__parsed ? telemetry.__parsed : parseTelemetry(telemetry || fx.telemetry);
  const circuitList = circuits || fx.estate.circuits;
  const inc = normaliseRecords(incidents ?? fx.records.incidents, 'incidents', 'incidentId');
  const mnt = normaliseRecords(maintenance ?? fx.records.maintenance, 'maintenance', 'maintenanceId');
  // Unplanned hard outages that are not customer-caused are the failures a carrier-side predictor should catch.
  const failures = inc
    .filter((i) => i.type === 'hard_outage' && i.cause !== 'customer_caused' && i.cause !== 'planned_maintenance')
    .map((i) => ({ incidentId: i.incidentId, circuitId: i.circuitId, start: ms(i.start), cause: i.cause }))
    .filter((f) => f.start >= tel.start && f.start < tel.end);
  const trend = []; const stat = []; const watchlist = [];
  for (const c of circuitList) {
    const series = buildCircuitSeries(tel, c);
    if (!series) continue;
    const mw = mnt.filter((m) => (m.circuitIds || [m.circuitId]).includes(c.circuitId)).map((m) => [ms(m.start), ms(m.end)]);
    const mask = cleanMask(tel, series, mw);
    const ta = trendAlerts(tel, c.circuitId, series, mask);
    trend.push(...ta);
    stat.push(...staticAlerts(tel, c.circuitId, series, mask));
    // current watchlist: alert in the last 72 h of the window with no failure since
    const recent = ta.filter((a) => a.at >= tel.end - 72 * HOUR && !failures.some((f) => f.circuitId === c.circuitId && f.start > a.at));
    for (const a of recent) watchlist.push({ circuitId: c.circuitId, since: iso(a.at), metric: a.metric, z: a.z, action: a.metric === 'rtt' ? 'Open a carrier ticket for latency drift; check utilisation and NTU temperature.' : 'Open a carrier ticket for rising errors/loss; request optic and access-port tests.' });
  }
  const trendScore = scoreAlerts(trend, failures);
  const staticScore = scoreAlerts(stat, failures);
  return {
    method: {
      trend: `Causal detector on hourly InErrors, ping loss % and ping_rtt: residual vs same-hour median of the previous ${PREDICT_CFG.baselineDays} days; alert when the ${PREDICT_CFG.recentHours}-hour median residual exceeds ${PREDICT_CFG.zThreshold} robust z (MAD) and is rising, sustained ${PREDICT_CFG.sustainHours} h.`,
      static: `Fixed thresholds per hourly poll: InErrors > ${PREDICT_CFG.staticThresholds.errors}, loss > ${PREDICT_CFG.staticThresholds.loss}%, ping_rtt > ${PREDICT_CFG.staticThresholds.rtt} ms.`,
      scoring: `An alert is a true warning if an unplanned, non-customer hard outage starts on the same circuit within the following ${PREDICT_CFG.horizonHours} h; otherwise it is a false alarm. Both methods use ${PREDICT_CFG.dedupeHours} h alert de-duplication and skip hours with downtime or maintenance.`,
      groundTruth: 'Incident records (data/statseeker/records.json), which the detectors never read.'
    },
    trend: trendScore,
    staticThreshold: staticScore,
    comparison: {
      extraFailuresDetected: trendScore.detected - staticScore.detected,
      falseAlarmsAvoided: staticScore.falseAlarms - trendScore.falseAlarms,
      medianWarningGainHours: trendScore.medianWarningHours != null && staticScore.medianWarningHours != null ? round(trendScore.medianWarningHours - staticScore.medianWarningHours, 1) : null
    },
    watchlist
  };
}

// ---------------------------------------------------------------- #39/#40 recovery prioritisation
function trafficFactor(site, atMs) {
  if (site.hours24) return 1;
  const local = (new Date(atMs).getUTCHours() + Number(site.utcOffset || 0) + 24) % 24;
  if (local >= 9 && local < 18) return 1;
  if ((local >= 7 && local < 9) || (local >= 18 && local < 22)) return 0.5;
  return 0.1;
}

/** #39/#40: rank concurrent incidents by revenue at risk per hour and patient-care impact. */
export function prioritiseRecovery({ incidents, sites, at } = {}) {
  const fx = loadStatseekerFixtures();
  const snap = fx.records.activeIncidentsSnapshot;
  const list = incidents ?? snap.incidents;
  const siteList = sites ?? fx.estate.sites;
  req(Array.isArray(list) && list.length, 'incidents must be a non-empty array', 'incidents');
  req(Array.isArray(siteList) && siteList.length, 'sites must be a non-empty array', 'sites');
  const atMs = ms(at || snap.at);
  req(Number.isFinite(atMs), 'at must be an ISO-8601 timestamp', 'at');
  const siteById = new Map(siteList.map((s) => [s.siteId, s]));
  const ranked = list.map((i) => {
    req(i && typeof i.incidentId === 'string' && typeof i.siteId === 'string', 'each incident needs incidentId and siteId', 'incidents');
    const site = siteById.get(i.siteId);
    req(site, `incident ${i.incidentId}: unknown site ${i.siteId}`, 'incidents.siteId');
    const fns = site.functions || {};
    const affected = i.affectedFunctions || Object.keys(fns);
    const base = i.state === 'down' ? 1 : Number(i.impairment ?? 0.35);
    const cover = i.failoverActive && site.failover?.lte ? Number(site.failover.coveragePct || 0) / 100 : 0;
    const eff = base * (1 - cover);
    const tf = trafficFactor(site, atMs);
    const lines = [];
    for (const f of affected) {
      const p = fns[f];
      if (!p) continue;
      let perHour = 0; let basis = '';
      if (f === 'payments') { perHour = p.revenuePerHourUsd * (p.cardSharePct / 100) * (1 - p.offlineAuthorisationPct / 100) * tf; basis = `${usd(p.revenuePerHourUsd)}/h sales x ${p.cardSharePct}% card x ${100 - p.offlineAuthorisationPct}% not authorisable offline x traffic ${tf}`; }
      if (f === 'pharmacy_rx') { perHour = p.rxPerHour * p.avgRxRevenueUsd * tf; basis = `${p.rxPerHour} Rx/h x ${usd(p.avgRxRevenueUsd)} x traffic ${tf}`; }
      if (f === 'inventory') { perHour = p.costPerHourUsd; basis = `${usd(p.costPerHourUsd)}/h replenishment and mis-pick cost`; }
      if (f === 'fulfilment') { perHour = p.ordersPerHour * p.avgOrderValueUsd * (p.lateShipmentCostPct / 100) * tf; basis = `${p.ordersPerHour} orders/h x ${usd(p.avgOrderValueUsd)} x ${p.lateShipmentCostPct}% late-shipment cost`; }
      lines.push({ function: f, revenueAtRiskPerHourUsd: round(perHour * eff), basis: `${basis} x impairment ${round(eff, 2)}` });
    }
    const revenue = lines.reduce((s, l) => s + l.revenueAtRiskPerHourUsd, 0);
    const patientCare = affected.includes('pharmacy_rx') && eff > 0;
    const multiplier = patientCare ? 1.5 : 1;
    const action = i.state === 'down' && !i.failoverActive
      ? 'Escalate to carrier P1 and dispatch field tech; ship LTE failover kit.'
      : i.state === 'down'
        ? 'Carrier P2 ticket; site runs on LTE failover, monitor LTE data cap.'
        : 'Carrier P3 ticket with Statseeker evidence; schedule remediation window.';
    return { incidentId: i.incidentId, siteId: i.siteId, siteName: site.name, siteType: site.type, state: i.state, failoverActive: Boolean(i.failoverActive), symptom: i.symptom || null, effectiveImpairment: round(eff, 2), revenueAtRiskPerHourUsd: round(revenue), patientCareImpact: patientCare, priorityScore: round(revenue * multiplier), lines, action };
  }).sort((a, b) => b.priorityScore - a.priorityScore || b.revenueAtRiskPerHourUsd - a.revenueAtRiskPerHourUsd);
  ranked.forEach((r, i) => { r.rank = i + 1; });
  return {
    at: iso(atMs),
    method: 'Revenue at risk per hour = sum over affected business functions of hourly value x impairment x (1 - failover coverage) x local traffic factor. Priority score applies a 1.5x weight where prescription processing is impaired (patient care).',
    totalRevenueAtRiskPerHourUsd: round(ranked.reduce((s, r) => s + r.revenueAtRiskPerHourUsd, 0)),
    ranked
  };
}

// ---------------------------------------------------------------- external intelligence (optional)
async function timedFetch(url) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS), headers: { 'User-Agent': 'PramanDesk-Statseeker/1.0' } });
    const latencyMs = Math.round(performance.now() - t0);
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    const excerpt = String(body?.answer || body?.summary || body?.verdict || '').slice(0, 240) || null;
    return { url, status: r.status, ok: r.ok, latencyMs, excerpt, verdict: body?.verdict || null };
  } catch (err) {
    return { url, status: null, ok: false, latencyMs: Math.round(performance.now() - t0), excerpt: null, error: err.name === 'TimeoutError' ? `timeout after ${EXTERNAL_TIMEOUT_MS} ms` : err.message };
  }
}

async function gatherExternal(cities, base) {
  const calls = [];
  for (const city of cities) {
    const q = encodeURIComponent(city);
    calls.push(timedFetch(`${base}/api/miner/weather-check?location=${q}`).then((r) => ({ ...r, city, kind: 'weather-check' })));
    calls.push(timedFetch(`${base}/api/miner/storm-alert?location=${q}`).then((r) => ({ ...r, city, kind: 'storm-alert' })));
  }
  return Promise.all(calls);
}

// ---------------------------------------------------------------- entrypoint
const USE_CASES = {
  sla: 'STATSEEKER_44_SERVICE_ASSURANCE',
  predict: 'STATSEEKER_42_PREDICTIVE_RELIABILITY',
  prioritise: 'STATSEEKER_39_40_RECOVERY_PRIORITISATION',
  full: 'STATSEEKER_44_SERVICE_ASSURANCE'
};

function buildSummary(mode, results) {
  const s = [];
  const sla = results.sla;
  if (sla) {
    const t = sla.totals;
    s.push(`Assessed ${t.circuitsAssessed} WAN circuits for ${sla.telemetryWindow.start.slice(0, 7)}; ${t.circuitMonthsInBreach} breached their SLA after removing maintenance, customer-caused and force-majeure minutes.`);
    s.push(`Of ${t.claims} filed credit claims totalling ${usd(t.claimedUsd)}, ${t.valid} are valid, ${t.partiallyValid} partially valid and ${t.invalid} invalid; ${usd(t.approvedUsd)} is supportable with evidence.`);
    s.push(`A further ${usd(t.recoverableUnclaimedUsd)} in breaches has no claim yet and is still inside the filing window; ${usd(t.forfeitedUsd)} was lost to late or missing filings.`);
  }
  const p = results.predict;
  if (p) {
    s.push(`Trend detection warned of ${p.trend.detected} of ${p.trend.failures} unplanned outages (median ${p.trend.medianWarningHours ?? 'n/a'} h ahead, ${p.trend.falseAlarms} false alarms) versus ${p.staticThreshold.detected} (median ${p.staticThreshold.medianWarningHours ?? 'n/a'} h, ${p.staticThreshold.falseAlarms} false alarms) for static thresholds.`);
  }
  const r = results.prioritise;
  if (r && r.ranked.length) {
    const top = r.ranked[0];
    s.push(`Recovery order for ${r.ranked.length} concurrent incidents starts with ${top.incidentId} at ${top.siteName} (${usd(top.revenueAtRiskPerHourUsd)}/h at risk${top.patientCareImpact ? ', prescriptions halted' : ''}); ${usd(r.totalRevenueAtRiskPerHourUsd)}/h is at risk in total.`);
  }
  return s.join(' ');
}

/**
 * runStatseekerAssurance(params)
 *  params.mode: 'sla' | 'predict' | 'prioritise' | 'full' (default 'full')
 *  optional: contract|contracts, telemetry, claims, incidents, maintenance, circuits, sites,
 *            activeIncidents, asOf, external (default true), minerBaseUrl
 */
export async function runStatseekerAssurance(params = {}) {
  const t0 = performance.now();
  const mode = String(params.mode || 'full').trim().toLowerCase().replace('prioritize', 'prioritise');
  const base = { useCase: USE_CASES[mode] || USE_CASES.full, mode, dataLabel: DATA_LABEL };
  try {
    req(MODES.includes(mode), `mode must be one of ${MODES.join(', ')}`, 'mode');
    const p = {};
    for (const k of ['contract', 'contracts', 'telemetry', 'claims', 'incidents', 'maintenance', 'circuits', 'sites', 'activeIncidents']) {
      if (params[k] != null && params[k] !== '') p[k] = parseMaybeJson(params[k], k);
    }
    const fx = loadStatseekerFixtures();
    const parsedTel = { __parsed: parseTelemetry(p.telemetry || fx.telemetry) };
    const results = {};
    if (mode === 'sla' || mode === 'full') {
      results.sla = assessServiceAssurance({ contract: p.contract ?? p.contracts, telemetry: parsedTel, incidents: p.incidents, maintenance: p.maintenance, claims: p.claims, circuits: p.circuits, asOf: params.asOf });
    }
    if (mode === 'predict' || mode === 'full') {
      results.predict = predictReliability({ telemetry: parsedTel, circuits: p.circuits, incidents: p.incidents, maintenance: p.maintenance });
    }
    if (mode === 'prioritise' || mode === 'full') {
      results.prioritise = prioritiseRecovery({ incidents: p.activeIncidents, sites: p.sites, at: params.at });
    }
    const computeMs = Math.round(performance.now() - t0);

    const receipts = [];
    const external = !(params.external === false || params.external === 'false' || params.external === '0');
    if (external) {
      const siteList = p.sites || fx.estate.sites;
      const circuitList = p.circuits || fx.estate.circuits;
      const cityOf = (siteId) => siteList.find((s) => s.siteId === siteId)?.city;
      const cities = new Set();
      const fmClaims = results.sla ? results.sla.claims.filter((c) => c.reasonCode === 'FORCE_MAJEURE') : [];
      for (const c of fmClaims) { const ct = circuitList.find((x) => x.circuitId === c.circuitId); const city = ct && cityOf(ct.siteId); if (city) cities.add(city); }
      if (results.prioritise) for (const r of results.prioritise.ranked.slice(0, 2)) { const city = cityOf(r.siteId); if (city) cities.add(city); }
      const minerBase = String(params.minerBaseUrl || process.env.PRAMAN_MINER_BASE_URL || DEFAULT_MINER_BASE).replace(/\/$/, '');
      receipts.push(...(await gatherExternal([...cities].slice(0, 3), minerBase)));
      // attach context to the consumers of the intelligence
      for (const c of fmClaims) {
        const ct = circuitList.find((x) => x.circuitId === c.circuitId);
        const city = ct && cityOf(ct.siteId);
        c.externalContext = receipts.filter((r) => r.city === city).map((r) => ({ kind: r.kind, ok: r.ok, excerpt: r.excerpt }));
        c.externalContextNote = 'Live Telegraph miner weather/storm checks describe current conditions at the site city. The historical force-majeure exclusion rests on the carrier notice in the incident record.';
      }
      if (results.prioritise) {
        for (const r of results.prioritise.ranked) {
          const storm = receipts.find((x) => x.city === cityOf(r.siteId) && x.kind === 'storm-alert' && x.ok);
          if (storm) r.weatherContext = storm.excerpt;
        }
      }
    }
    return {
      ok: true,
      ...base,
      useCases: mode === 'full' ? ['#44 Network Service Assurance & Contract Intelligence', '#42 Predictive Network Reliability', '#39 Retail revenue continuity', '#40 Pharmacy continuity'] : undefined,
      summary: buildSummary(mode, results),
      results,
      receipts,
      dataSource: {
        api: 'Statseeker RESTful API v2.1 object model (cdt_device: ping_rtt, ping_lost1, ping_lost2, ping_state; cdt_port: InErrors, RxUtil; formats=vals, interval=3600)',
        docs: API_DOC_URL,
        simulated: !p.telemetry,
        fixtures: p.telemetry ? 'caller-supplied telemetry' : 'data/statseeker/*.json (SIMULATED estate, seed 4401)'
      },
      timing: { computeMs, totalMs: Math.round(performance.now() - t0) }
    };
  } catch (err) {
    if (err instanceof InputError) {
      return { ok: false, ...base, status: 400, error: err.message, field: err.field };
    }
    return { ok: false, ...base, status: 500, error: `Statseeker assurance failed: ${err.message}` };
  }
}

export { DATA_LABEL as STATSEEKER_DATA_LABEL, PREDICT_CFG as STATSEEKER_PREDICT_CONFIG };
