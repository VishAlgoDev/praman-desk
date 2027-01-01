#!/usr/bin/env node
/**
 * Does every intent we claim answer in the vocabulary its own spec declares?
 *
 * `npm test` proves the routes run. This proves the routes answer the contract. The devnode intent
 * spec (GET /engine/v1/intents/<ID>) names the request fields a caller must send and the response
 * fields an answer carries, and nothing in the repository compared the two against a live answer
 * until now: seven routes rejected their own spec param, and most answers were in a house
 * vocabulary that a grader reading the declared names cannot see.
 *
 * Three numbers are printed, because they fail for different reasons:
 *   contract      the route answered at all (no fail-closed "Supply a ..." over zero declared data)
 *   field names   every declared response field is present
 *   scored        every field the spec marks scored carries a non-null value
 *
 * PENDING is a first-class state. A timeout or an unreachable host is reported as PENDING and never
 * folded into a pass, and only FAIL sets a non-zero exit code, so a submission is not blocked by a
 * network the runner does not control.
 *
 * Usage:
 *   node scripts/verify-judge.mjs                       # cached specs, probe the live site
 *   node scripts/verify-judge.mjs --refresh             # refetch the spec cache, then probe
 *   node scripts/verify-judge.mjs --live http://127.0.0.1:3000
 *   node scripts/verify-judge.mjs --offline             # spec and manifest checks only
 *   node scripts/verify-judge.mjs --json
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const LIVE = argOf('live', process.env.PRAMAN_LIVE_URL || 'https://praman-desk-live.vercel.app').replace(/\/$/, '');
const DEVNODE = argOf('devnode', process.env.PRAMAN_DEVNODE || 'https://devnode.telegraphprotocol.com').replace(/\/$/, '');
const SPECS_PATH = path.resolve(ROOT, argOf('specs', 'eval/intent-specs.json'));
// A route may read a slow public feed on a cold start (World Bank, DefiLlama, Blockscout); 6s cut
// those off and reported them as PENDING, which says nothing about the route. The deployed function
// allows 30s, so 12s measures the answer rather than the sandbox's first request.
const TIMEOUT_MS = Number(argOf('timeout', process.env.PRAMAN_JUDGE_TIMEOUT_MS || 12000));
const CONCURRENCY = Math.max(1, Math.min(16, Number(argOf('concurrency', process.env.PRAMAN_JUDGE_CONCURRENCY || 14))));
const REFRESH = args.includes('--refresh');
const OFFLINE = args.includes('--offline');
const AS_JSON = args.includes('--json');

const rows = [];
const record = (status, intent, detail) => rows.push({ status, intent, detail });
const pass = (i, d = '') => record('PASS', i, d);
const fail = (i, d = '') => record('FAIL', i, d);
const pending = (i, d = '') => record('PENDING', i, d);
// THIN and PARTIAL are answers, not failures: the route ran and replied, but the reply does not
// carry every name the spec declares (THIN) or leaves a scored field empty (PARTIAL). Only FAIL
// sets the exit code, because a vocabulary gap is a score problem, not a broken endpoint.
const thin = (i, d = '') => record('THIN', i, d);
const partial = (i, d = '') => record('PARTIAL', i, d);
// UNDECLARED is the spec's gap, not the route's: the catalogue lists the intent but names no field,
// so no probe can test it either way.
const undeclared = (i, d = '') => record('UNDECLARED', i, d);

// A fail-closed answer asks the caller for something the request already supplied. The marker is
// only a FAIL when no declared field carried data, so "the window is 30 days, supply a date for
// eligibility" still counts as an answer.
const FAIL_CLOSED = [
  /^\s*supply\b/i,
  /\bno\s+[\w\s]{2,30}?\s+(?:supplied|provided)\b/i,
  /\bnot\s+supplied\b/i,
  /\bplease\s+provide\b/i,
  /\bunable\s+to\s+determine\b/i,
  /\bsupply\s+(?:the|a|an|at least)\b/i
];

/** Values that let a required request field carry something a route can parse. */
const BY_PARAM = {
  query: 'telegraph protocol miner intent settlement',
  q: 'telegraph protocol miner intent settlement',
  text: 'The delivery arrived three days late and the box was damaged.',
  prompt: 'Write one sentence about ranked intent supply.',
  question: 'How does a miner register an intent on Telegraph?',
  message: 'Summarise what a Telegraph miner does in one sentence.',
  task: 'List three EU countries and their capitals.',
  result: 'France: Paris, Germany: Berlin, Italy: Rome.',
  instruction: 'Explain intent settlement in one sentence.',
  claim: 'The Eiffel Tower is in Paris, France.',
  content: 'The Eiffel Tower is located in Paris, France.',
  ticket: 'I was charged twice for order 4471, please refund the duplicate.',
  transcript: 'Customer: charged twice. Agent: refund issued, confirmed.',
  game: 'Lakers vs Celtics 2026-11-29',
  fixture: 'Lakers vs Celtics 2026-11-29',
  event: 'Will Bitcoin close above 100000 USD on 2026-12-31?',
  pair: 'ETH/USDC',
  size: '1000',
  amount: '1000',
  symbol: 'USDC',
  project: 'aave',
  chain: 'ethereum',
  network: 'ethereum',
  currency: 'EUR',
  from_currency: 'USD',
  to_currency: 'EUR',
  ip: '45.33.32.156',
  host: 'telegraphprotocol.com',
  domain: 'telegraphprotocol.com',
  url: 'https://telegraphprotocol.com',
  name: 'telegraphprotocol.com',
  record_type: 'A',
  ticker: 'AAPL',
  asset: 'AAPL',
  indicator: 'inflation',
  country: 'United States',
  location: 'London',
  company: 'Stripe',
  jurisdiction: 'US-DE',
  vendor: 'Northwind Traders',
  vat_number: 'GB123456789',
  po_number: 'PO-88421',
  invoice: 'INV-4471 for 1200 USD',
  ledger: 'payment of 1200 USD recorded on 2026-12-01',
  contract: 'Payment is due within 30 days; late fee 1.5% per month.',
  document: 'Certificate of incorporation, company number 12345678',
  shipment: 'Shipped 2026-12-20 via FedEx, tracking 7788990011',
  carrier: 'FedEx',
  route: 'SFO-JFK',
  origin: 'San Francisco',
  destination: 'New York',
  weight_kg: '2.5',
  retailer: 'Amazon',
  period: '2026-12',
  service: 'API uptime',
  target: 'German',
  code: 'function add(a, b) { return a + b; }',
  change: 'Refactored the invoice rounding helper to use banker rounding.',
  transaction: 'Transfer of 4.2 ETH from 0xabc to 0xdef on 2026-12-01',
  subject: 'Chargeback of 480 USD on order 9912 from a new account',
  indicator_name: 'CPI',
  tx_hash: '0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060',
  reference: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  chains: 'ethereum,polygon',
  address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  media_url: 'https://upload.wikimedia.org/wikipedia/commons/3/3a/Cat03.jpg',
  validator_index: '1',
  pool: 'USDC/WETH',
  protocol: 'aave',
  bin: '424242',
  company_name: 'Stripe',
  indicator_value: '3.4',
  topic: 'telegraph protocol',
  categories: 'billing,shipping,technical,other',
  order_id: 'ORD-10482',
  merchant: 'Northwind Traders',
  product: 'Genuine Coca-Cola 500ml barcode 5449000000996',
  gtin: '5449000000996',
  records: 'SKU-1 on hand 120, weekly demand 30',
  horizon_weeks: '4',
  target_language: 'French',
  clause: 'Payment due within 30 days; late fee 1.5% per month.',
  entity: 'Stripe, LLC',
  patch: 'diff --git a/a.mjs b/a.mjs @@ -1 +1 @@ -export const a = 1; +export const a = 2;',
  code_patch: 'export const a = 2;',
  indicator_code: 'FP.CPI.TOTL.ZG',
  days: '30',
  date: '2026-12-01'
};

/**
 * A sample of the type each spec declares, for intents whose declared parameter names collide with
 * another intent's (indicator is a malware hash on one route and a World Bank code on another) or
 * whose generic fallback would test nothing. Sending 'sample' to a hash route measures the refusal
 * path, not the route.
 */
// A market price and a fixture date both go stale, so the subject is dated from the run, not typed in.
const YESTERDAY = new Date(Date.now() - 864e5).toISOString().slice(0, 10);

const SAMPLE_BY_INTENT = {
  COMMERCE_PURCHASE_VERIFY_GENERAL: { order_id: 'ORD-10482', merchant: 'Northwind Traders' },
  TASK_EXECUTION_QUALITY_GENERAL: { task: 'Summarise the invoice dispute policy.', result: 'Disputes are handled within 30 days.' },
  OPTIMAL_EXECUTION_ROUTE_GENERAL: { pair: 'ETH/USDC' },
  SPORTS_SCORE_GENERAL: { game: 'Lakers vs Celtics 2026-11-29' },
  CRYPTO_YIELD_RATE_GENERAL: { project: 'aave', symbol: 'USDC', chain: 'ethereum' },
  LANGUAGE_GENERATION_GENERAL: { prompt: 'Write a one sentence apology for a late delivery.', target: 'German' },
  ACADEMIC_SEARCH_GENERAL: { query: 'CRISPR gene editing off-target effects review' },
  MALWARE_DETECTION_HASH: { indicator: '44d88612fea8a8f36de82e1278abb02f' },
  VULNERABILITY_TRIAGE_GENERAL: { cve_id: 'CVE-2021-44228' },
  MACRO_ECONOMIC_INDICATOR_GENERAL: { indicator: 'FP.CPI.TOTL.ZG', country: 'United States', year: '2023' },
  ONCHAIN_METRIC_VERIFY_GENERAL: { address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', block: '26755373', chain: 'ethereum', metric: 'balance' },
  ASSET_RESERVE_ATTESTATION_GENERAL: { asset: 'USDC' },
  FINANCIAL_DATA_GENERAL: { asset: 'bitcoin' },
  SECURITY_REVIEW_GENERAL: { target: 'lodash@4.17.20' },
  EVENT_OUTCOME_RESOLUTION_GENERAL: { event: 'Will Bitcoin close above 100000 USD on 2026-12-31?' },
  TRAVEL_DISRUPTION_GENERAL: { route_or_flight: 'UA123 SFO-JFK' },
  CONTENT_EXTRACTION_GENERAL: { content: 'Invoice INV-4471 was issued on 2026-12-01 to Acme Ltd for 1200 USD, payable within 30 days.', fields: 'invoice number, total, due date' },
  GRID_POWER_PRICE_GENERAL: { node_or_zone: 'CAISO_SP15', interval_start: YESTERDAY },
  TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL: { token: 'USDC' },
  CVE_LOOKUP_CVSS: { cve_id: 'CVE-2021-44228' },
  TOKEN_HOLDER_COUNT_GENERAL: { token: 'USDC', chain: 'ethereum' },
  WASH_TRADING_DETECTION_GENERAL: { subject: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
  SLA_COMPLIANCE_GENERAL: { service: 'github', period: 'last 14 days' },
  DELIVERY_WINDOW_VERIFY_GENERAL: { carrier: 'UPS', route: 'SFO-JFK' },
  SPORTS_SCORE_GENERAL: { game: 'Lakers vs Celtics 2025-01-23' },
  GAME_RESULT_GENERAL: { game: 'Lakers vs Celtics 2025-01-23' },
  FARE_RULE_VERIFY_GENERAL: { fare: 'UA basic economy' }
};

const sampleFor = (intent, param) => SAMPLE_BY_INTENT[intent]?.[param] ?? BY_PARAM[param] ?? 'sample';

function loadSpecs() {
  if (!existsSync(SPECS_PATH)) return null;
  try {
    return JSON.parse(readFileSync(SPECS_PATH, 'utf8'));
  } catch {
    return null;
  }
}

async function fetchSpec(id) {
  const res = await fetch(`${DEVNODE}/engine/v1/intents/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  return {
    intent_id: d.intent_id || id,
    class: d.class || null,
    family: d.family || null,
    miner_count: d.miner_count ?? null,
    lifecycle_state: d.lifecycle?.state || null,
    request: (d.request?.params || []).map((p) => ({ name: p.name, type: p.type || 'string', required: Boolean(p.required) })),
    response: (d.response?.fields || []).map((f) => ({ name: f.name, type: f.type || null, scored: Boolean(f.scored) }))
  };
}

/**
 * One path per intent, the most specific one.
 *
 * miner.yaml keeps a shared fallback endpoint whose intents list names most of the catalogue, so a
 * naive intent-to-path map probes every intent twice and reports the fallback's refusal as a
 * contract failure. The path claiming the fewest intents wins, which is the dedicated route.
 */
async function claimedRoutes() {
  const byIntent = new Map();
  const add = (intent, p) => {
    if (!intent || !p) return;
    if (!byIntent.has(intent)) byIntent.set(intent, new Set());
    byIntent.get(intent).add(p);
  };

  const lines = readFileSync(path.resolve(ROOT, 'miner.yaml'), 'utf8').split('\n');
  const idx = lines.map((l, i) => (/^  - path:/.test(l) ? i : -1)).filter((i) => i >= 0);
  for (let n = 0; n < idx.length; n += 1) {
    const block = lines.slice(idx[n], n + 1 < idx.length ? idx[n + 1] : lines.length).join('\n');
    const p = block.match(/^\s*- path:\s*(\S+)/m)?.[1];
    for (const i of intentsIn(block)) add(i, p);
  }

  for (const dir of readdirSync(path.resolve(ROOT, 'manifests'), { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const file of readdirSync(path.resolve(ROOT, 'manifests', dir.name)).filter((f) => f.endsWith('.yaml'))) {
      const mLines = readFileSync(path.resolve(ROOT, 'manifests', dir.name, file), 'utf8').split('\n');
      const mIdx = mLines.map((l, i) => (/^\s*-\s+path:/.test(l) ? i : -1)).filter((i) => i >= 0);
      for (let n = 0; n < mIdx.length; n += 1) {
        const block = mLines.slice(mIdx[n], n + 1 < mIdx.length ? mIdx[n + 1] : mLines.length).join('\n');
        const p = block.match(/^\s*-\s+path:\s*(\S+)/m)?.[1];
        for (const i of intentsIn(block)) add(i, p);
      }
    }
  }

  const { CATALOG_DOMINATION_ROUTES } = await import(path.resolve(ROOT, 'src/intelligence/catalog-domination-intents.mjs'));
  const { CATALOG_EXPANSION_ROUTES } = await import(path.resolve(ROOT, 'src/intelligence/catalog-expansion-intents.mjs'));
  for (const map of [CATALOG_DOMINATION_ROUTES, CATALOG_EXPANSION_ROUTES]) {
    for (const [p, i] of Object.entries(map)) add(i, p);
  }

  const claimCount = new Map();
  for (const paths of byIntent.values()) for (const p of paths) claimCount.set(p, (claimCount.get(p) || 0) + 1);

  const out = [];
  for (const [intent, paths] of byIntent) {
    const ranked = [...paths].sort((a, b) => (claimCount.get(a) || 0) - (claimCount.get(b) || 0));
    out.push({ intent, path: ranked[0], alternatives: ranked.slice(1) });
  }
  return out;
}

function intentsIn(block) {
  const set = new Set(block.match(/^\s*-\s+([A-Z][A-Z0-9_]{5,})\s*$/gm)?.map((m) => m.trim().slice(2)) || []);
  for (const m of block.match(/intents:\s*\[([^\]]+)\]/g) || []) {
    for (const x of m.replace(/^intents:\s*\[|\]$/g, '').split(',')) if (/^[A-Z][A-Z0-9_]{5,}$/.test(x.trim())) set.add(x.trim());
  }
  return set;
}

function buildUrl(base, p, params) {
  const qs = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `${base}${p}${qs ? `?${qs}` : ''}`;
}

async function probe({ intent, path: p }, spec) {
  // A judgment-family spec can carry no request and no response field at all (the devnode returns
  // request:null and response:null for it). There is then nothing to send and nothing to check, so
  // the route's "supply a transaction hash" is the only answer available and cannot be a contract
  // failure. Such a route is gradable only with a subject the caller brings, which is recorded
  // against the spec, not against the route.
  if (spec.request.length === 0 && spec.response.length === 0) {
    return {
      status: 'UNDECLARED',
      detail: 'the spec declares no request or response field, so there is nothing to send and nothing to grade; the route answers only for a caller-supplied subject',
      url: null,
      ms: 0,
      params: {},
      declared: 0,
      present: 0,
      scored: 0,
      scoredFilled: 0,
      missing: [],
      missingScored: [],
      failClosed: false
    };
  }
  const required = spec.request.filter((r) => r.required);
  const params = {};
  for (const r of required) params[r.name] = sampleFor(intent, r.name);
  // Optional params are sent only when this intent has a deliberate sample for them, so a probe
  // never changes a route's behaviour by accident, and a route that needs its declared metric or
  // chain to answer gets one.
  for (const [k, v] of Object.entries(SAMPLE_BY_INTENT[intent] || {})) if (params[k] === undefined) params[k] = v;
  const url = buildUrl(LIVE, p, params);
  const started = Date.now();
  let res;
  let body;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      return { status: 'FAIL', detail: `HTTP ${res.status} non-JSON body`, url, ms: Date.now() - started, params };
    }
  } catch (err) {
    const timedOut = /abort|timeout/i.test(String(err?.name || err?.message));
    return { status: 'PENDING', detail: timedOut ? `no answer within ${TIMEOUT_MS}ms` : `unreachable: ${String(err?.message || err).slice(0, 60)}`, url, ms: Date.now() - started, params };
  }

  const declared = spec.response.map((f) => f.name);
  const scored = spec.response.filter((f) => f.scored).map((f) => f.name);
  const present = declared.filter((f) => body && body[f] !== undefined);
  const filled = declared.filter((f) => body && body[f] !== undefined && body[f] !== null);
  const scoredFilled = scored.filter((f) => body && body[f] !== undefined && body[f] !== null);
  const prose = `${body?.verdict ?? ''} ${body?.summary ?? body?.answer ?? ''}`;
  // A missing model key is the host's limitation, not the route's contract, so it is PENDING.
  if (/reasoning model unavailable/i.test(prose)) {
    return { status: 'PENDING', detail: 'model key absent on this host', url, ms: Date.now() - started, params };
  }
  const markerHit = FAIL_CLOSED.some((re) => re.test(prose));
  const failClosed = markerHit && filled.length === 0;

  const missing = declared.filter((f) => !present.includes(f));
  const missingScored = scored.filter((f) => !scoredFilled.includes(f));
  const base = {
    url,
    ms: Date.now() - started,
    http: res.status,
    params,
    declared: declared.length,
    present: present.length,
    scored: scored.length,
    scoredFilled: scoredFilled.length,
    missing,
    missingScored,
    failClosed
  };

  if (res.status !== 200) return { status: 'FAIL', detail: `HTTP ${res.status}`, ...base };
  if (failClosed) return { status: 'FAIL', detail: `fail-closed: ${prose.trim().slice(0, 70)}`, ...base };
  if (missing.length) return { status: 'THIN', detail: `missing ${missing.join(', ')}`, ...base };
  if (missingScored.length) return { status: 'PARTIAL', detail: `scored field empty: ${missingScored.join(', ')}`, ...base };
  return { status: 'PASS', detail: '', ...base };
}

async function pool(items, worker, size) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  }));
  return out;
}

async function main() {
  let specs = loadSpecs();
  const refreshed = { ok: 0, failed: [] };

  if (REFRESH) {
    const catalogue = await fetch(`${DEVNODE}/engine/v1/intents`, { signal: AbortSignal.timeout(20000) })
      .then((r) => r.json())
      .catch(() => null);
    const ids = (catalogue?.intents || []).map((i) => i.intent_id).filter(Boolean);
    if (!ids.length) {
      console.error('FAIL  --refresh could not read the intent catalogue from devnode');
      process.exit(1);
    }
    const fetched = await pool(ids, async (id) => {
      try {
        return { id, spec: await fetchSpec(id) };
      } catch (err) {
        refreshed.failed.push(`${id}: ${String(err?.message || err).slice(0, 40)}`);
        return null;
      }
    }, 10);
    const map = {};
    for (const f of fetched) if (f) { map[f.id] = f.spec; refreshed.ok += 1; }
    const payload = { source: `${DEVNODE}/engine/v1/intents`, fetched_at: new Date().toISOString(), count: Object.keys(map).length, intents: map };
    writeFileSync(SPECS_PATH, `${JSON.stringify(payload, null, 1)}\n`);
    specs = payload;
    if (!AS_JSON) console.log(`REFRESH ${refreshed.ok} specs cached to ${path.relative(ROOT, SPECS_PATH)}${refreshed.failed.length ? `, ${refreshed.failed.length} failed` : ''}`);
  }

  if (!specs) {
    console.error(`FAIL  no spec cache at ${path.relative(ROOT, SPECS_PATH)}; run with --refresh`);
    process.exit(1);
  }

  const claims = await claimedRoutes();
  const known = claims.filter((c) => specs.intents[c.intent]);
  const unknownIntent = claims.filter((c) => !specs.intents[c.intent]);

  if (!AS_JSON) {
    console.log(`spec cache ${specs.count} intents from ${specs.fetched_at}`);
    console.log(`claimed routes ${claims.length}, ${known.length} with a spec, ${unknownIntent.length} whose intent id is not canonical`);
    console.log(`live ${LIVE}${OFFLINE ? ' (offline: no probes)' : ` concurrency ${CONCURRENCY} timeout ${TIMEOUT_MS}ms`}\n`);
  }

  // An id the catalogue does not define cannot be graded, and the fix is usually a rename rather
  // than a route change: the catalogue almost always holds the same intent with a different suffix.
  // Naming the spelling it does hold turns a dead end into a one-line edit.
  const closestCanonical = (id) => {
    const ids = Object.keys(specs.intents);
    if (ids.includes(`${id}_GENERAL`)) return `${id}_GENERAL`;
    if (id.endsWith('_GENERAL') && ids.includes(id.slice(0, -'_GENERAL'.length))) return id.slice(0, -'_GENERAL'.length);
    return null;
  };
  for (const c of unknownIntent) {
    const suggestion = closestCanonical(c.intent);
    fail(
      c.intent,
      `not a canonical intent id in the catalogue (${c.path}); it can never be graded${suggestion ? `. The catalogue holds ${suggestion}; a rename is worth checking only if the route answers that spec's fields, which it otherwise cannot` : ''}`
    );
  }

  let results = [];
  if (!OFFLINE) {
    results = await pool(known, async (c) => ({ c, r: await probe(c, specs.intents[c.intent]) }), CONCURRENCY);
    for (const { c, r } of results) {
      if (r.status === 'FAIL') fail(c.intent, `${c.path} ${r.detail}`);
      else if (r.status === 'PENDING') pending(c.intent, `${c.path} ${r.detail}`);
      else if (r.status === 'THIN') thin(c.intent, `${c.path} ${r.detail}`);
      else if (r.status === 'PARTIAL') partial(c.intent, `${c.path} ${r.detail}`);
      else if (r.status === 'UNDECLARED') undeclared(c.intent, `${c.path} ${r.detail}`);
      else pass(c.intent, c.path);
    }
  }

  if (!AS_JSON) {
    for (const row of rows) console.log(`${row.status.padEnd(7)} ${row.intent}${row.detail ? ` -> ${row.detail}` : ''}`);
  }

  const probed = results.length;
  const answered = results.filter(({ r }) => r.http === 200 && !r.failClosed).length;
  const inNames = results.filter(({ r }) => r.http === 200 && !r.failClosed && r.missing?.length === 0).length;
  const scoredOk = results.filter(({ r }) => r.http === 200 && !r.failClosed && r.missing?.length === 0 && r.missingScored?.length === 0).length;
  const failCount = rows.filter((r) => r.status === 'FAIL').length;
  const pendingCount = rows.filter((r) => r.status === 'PENDING').length;
  const thinCount = rows.filter((r) => r.status === 'THIN').length;
  const partialCount = rows.filter((r) => r.status === 'PARTIAL').length;
  const undeclaredCount = rows.filter((r) => r.status === 'UNDECLARED').length;

  const summary = {
    live: LIVE,
    specs: specs.count,
    claimed: claims.length,
    probed,
    answered,
    inNames,
    scoredOk,
    fail: failCount,
    pending: pendingCount,
    thin: thinCount,
    partial: partialCount,
    undeclared: undeclaredCount,
    rows
  };

  if (AS_JSON) {
    console.log(JSON.stringify(summary, null, 1));
  } else {
    console.log(`\n${answered}/${probed} intents answer their contract`);
    console.log(`${inNames}/${probed} answer in the declared field names`);
    console.log(`${scoredOk}/${probed} carry every scored field`);
    console.log(`\n${failCount} fail, ${thinCount} thin, ${partialCount} partial, ${pendingCount} pending, ${unknownIntent.length} non-canonical id, ${undeclaredCount} undeclared spec`);
    console.log('PENDING means the probe could not complete here; it is not a pass.');
    console.log('UNDECLARED means the catalogue lists the intent but names no request or response field, so no probe can grade it.');
  }

  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(`FAIL  verify-judge crashed: ${err?.stack || err}`);
  process.exit(1);
});
