#!/usr/bin/env node
/**
 * Blind grade for the ten canonical Wave 2 intents.
 *
 * Every case is a real request with a real answer, and every case checks the answer's
 * meaning rather than the transport: a 200 with a constant verdict is a failure here, not
 * a pass. Each intent is also asked a question it should refuse, because an endpoint that
 * cannot say "I cannot tell" is not an intelligence product.
 *
 * Usage:
 *   node scripts/blind-grade-wave2.mjs                       # against the live deployment
 *   node scripts/blind-grade-wave2.mjs --base http://127.0.0.1:3499
 *   node scripts/blind-grade-wave2.mjs --strict              # non-zero exit if any intent fails
 */
import { writeFileSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', 'https://praman-desk-live.vercel.app').replace(/\/$/, '');
const STRICT = process.argv.includes('--strict');
const JSON_OUT = arg('json', '');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const nonEmpty = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v));

/**
 * `field` is the response field a buyer would read to decide something. It must vary
 * across cases; if it does not, the endpoint is answering with a constant and the intent
 * is excluded no matter how many cases returned 200.
 */
const INTENTS = [
  {
    intent: 'THREAT_INTELLIGENCE_INDICATOR',
    path: '/api/miner/threat-intel',
    field: 'verdict',
    cases: [
      { name: 'listed SDN entity is flagged', params: { indicator: 'Bank Rossiya' }, check: (d) => d.malicious === true && d.verdict === 'MALICIOUS' },
      { name: 'public resolver IP is not flagged', params: { indicator: '8.8.8.8' }, check: (d) => d.malicious === false && d.indicator_type === 'ipv4' && nonEmpty(d.sources) },
      { name: 'domain typed correctly', params: { indicator: 'example.com' }, check: (d) => d.indicator_type === 'domain_or_url' && d.malicious === false },
      { name: 'arbitrary text is not called malicious', params: { indicator: 'zzz not an indicator zzz' }, check: (d) => d.malicious !== true },
    ],
  },
  {
    intent: 'URL_SCAN_VERDICT',
    path: '/api/miner/url-scan',
    field: 'verdict',
    cases: [
      { name: 'reachable https URL resolves', params: { url: 'https://example.com' }, check: (d) => d.safe === true && d.dns_resolves === true && d.tls_present === true },
      { name: 'non-URL abstains', params: { url: 'notaurl' }, check: (d) => d.verdict === 'INSUFFICIENT_CONTEXT' && d.safe == null },
      { name: 'dead domain is not called safe', params: { url: 'https://nxdomain12345.invalid' }, check: (d) => d.dns_resolves === false && d.safe !== true },
    ],
  },
  {
    intent: 'IP_GEOLOCATION_GENERAL',
    path: '/api/miner/ip-geolocation',
    field: 'country',
    cases: [
      { name: '1.1.1.1 geolocates', params: { ip: '1.1.1.1' }, check: (d) => d.ok === true && nonEmpty(d.country) && num(d.latitude) != null },
      { name: '8.8.8.8 geolocates differently', params: { ip: '8.8.8.8' }, check: (d) => d.ok === true && d.country === 'United States' },
      { name: 'invalid address abstains', params: { ip: '999.999.999.999' }, check: (d) => d.ok === false && d.verdict === 'unavailable' },
    ],
  },
  {
    intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
    path: '/api/miner/b2b-identity',
    field: 'verdict',
    cases: [
      { name: 'known domain resolves to an entity', params: { domain: 'stripe.com' }, check: (d) => d.found === true && d.verdict === 'Verified' },
      { name: 'unknown domain is not verified', params: { domain: 'nonexistent-xyz-12345.com' }, check: (d) => d.found === false && d.verdict !== 'Verified' },
    ],
  },
  {
    intent: 'STOCK_PRICE_US_EQUITY',
    path: '/api/miner/stock-price',
    field: 'symbol',
    cases: [
      { name: 'AAPL quotes', params: { ticker: 'AAPL' }, check: (d) => d.ok === true && d.symbol === 'AAPL' && num(d.price) > 0 },
      { name: 'MSFT quotes separately', params: { ticker: 'MSFT' }, check: (d) => d.ok === true && d.symbol === 'MSFT' && num(d.price) > 0 },
      { name: 'invalid ticker abstains', params: { ticker: 'ZZZZINVALID' }, check: (d) => d.ok === false && d.verdict === 'error' },
    ],
  },
  {
    intent: 'SHIPMENT_DELAY_RISK_GENERAL',
    path: '/api/miner/shipment-delay',
    field: 'risk_level',
    cases: [
      { name: 'named route produces a bounded probability', params: { shipment: 'Shanghai to Los Angeles' }, check: (d) => d.ok === true && num(d.delay_probability) > 0 && num(d.delay_probability) <= 1 },
      { name: 'corridor disruption raises the risk', params: { shipment: 'Red Sea diversion to Rotterdam' }, check: (d) => d.ok === true && ['high', 'severe'].includes(d.risk_level) },
      { name: 'unparseable text abstains instead of inventing risk', params: { shipment: 'zzz' }, check: (d) => d.ok === false && d.delay_probability == null && d.verdict === 'insufficient_route' },
    ],
  },
  {
    intent: 'NEWS_SEARCH_GENERAL',
    path: '/api/miner/research',
    field: 'verdict',
    cases: [
      { name: 'newsworthy query returns sourced items', params: { query: 'Australian cyber attack' }, check: (d) => d.found === true && nonEmpty(d.sources) },
      { name: 'nonsense query abstains', params: { query: 'asdkjhasdkjhasd' }, check: (d) => d.found === false && d.verdict === 'insufficient_evidence' },
    ],
  },
  {
    intent: 'DNS_RECORD_LOOKUP_GENERAL',
    path: '/api/miner/dns-lookup',
    field: 'verdict',
    cases: [
      { name: 'A records for a live domain', params: { domain: 'nab.com.au' }, check: (d) => d.verdict === 'found' && nonEmpty(d.records) },
      { name: 'MX records for a live domain', params: { domain: 'gmail.com', record_type: 'MX' }, check: (d) => d.verdict === 'found' && nonEmpty(d.records) },
      { name: 'non-existent domain is nxdomain, not found', params: { domain: 'nxdomain12345.invalid' }, check: (d) => d.verdict === 'nxdomain' },
    ],
  },
  {
    intent: 'EMAIL_SECURITY_GENERAL',
    path: '/api/miner/email-security',
    field: 'verdict',
    cases: [
      { name: 'hardened domain audits cleanly', params: { domain: 'gmail.com' }, check: (d) => d.ok === true && d.spf_present === true && d.dmarc_present === true },
      { name: 'enterprise domain returns a real verdict', params: { domain: 'nab.com.au' }, check: (d) => d.ok === true && ['BASELINE_OK', 'PARTIAL_HARDENING_NEEDED'].includes(d.verdict) },
      { name: 'non-existent domain is not a hardening finding', params: { domain: 'nxdomain12345.invalid' }, check: (d) => d.ok === false && d.verdict === 'DOMAIN_NOT_FOUND' },
    ],
  },
  {
    intent: 'SERVER_UPTIME_MONITOR_GENERAL',
    path: '/api/miner/server-uptime',
    field: 'verdict',
    cases: [
      { name: 'reachable host reports up', params: { host: 'github.com' }, check: (d) => d.up === true && d.verdict === 'Up' },
      { name: 'unreachable host abstains', params: { host: 'nxdomain12345.invalid' }, check: (d) => d.up !== true && d.verdict === 'unavailable' },
    ],
  },
];

async function runCase(intent, c) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(c.params)) qs.set(k, v);
  const url = `${BASE}${intent.path}?${qs.toString()}`;
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    const body = await res.json().catch(() => null);
    const ms = Date.now() - t0;
    if (!res.ok || !body) return { ok: false, why: `HTTP ${res.status}`, ms, body: null };
    const pass = Boolean(c.check(body));
    return { ok: pass, why: pass ? 'met' : 'assertion failed', ms, body };
  } catch (e) {
    return { ok: false, why: String(e.message).slice(0, 60), ms: Date.now() - t0, body: null };
  }
}

const rows = [];
for (const intent of INTENTS) {
  const results = [];
  for (const c of intent.cases) {
    const r = await runCase(intent, c);
    results.push({ case: c.name, ...r });
    process.stdout.write(`  ${r.ok ? 'PASS' : 'FAIL'}  ${intent.intent} :: ${c.name}${r.ok ? '' : ` (${r.why})`}\n`);
  }
  const passed = results.filter((r) => r.ok).length;
  const values = [...new Set(results.filter((r) => r.body).map((r) => JSON.stringify(r.body[intent.field] ?? null)))];
  // A field that never changes means the endpoint answers with a constant. Two cases are
  // not enough to prove variation, so require at least two distinct values.
  const varies = values.length >= 2;
  const score = passed / results.length;
  rows.push({
    intent: intent.intent,
    path: intent.path,
    field: intent.field,
    cases: results.length,
    passed,
    score,
    distinct_values: values.length,
    varies,
    median_ms: results.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(results.length / 2)],
    eligible: score >= 0.9 && varies,
    failures: results.filter((r) => !r.ok).map((r) => `${r.case}: ${r.why}`),
  });
}

console.log('\n' + 'INTENT'.padEnd(36) + 'PASS   SCORE  FIELD      VALUES  MEDIAN  VERDICT');
console.log('-'.repeat(92));
for (const r of rows) {
  console.log(
    r.intent.padEnd(36) +
    `${r.passed}/${r.cases}`.padEnd(7) +
    `${(r.score * 100).toFixed(0)}%`.padEnd(7) +
    String(r.field).padEnd(11) +
    String(r.distinct_values).padEnd(8) +
    `${r.median_ms}ms`.padEnd(8) +
    (r.eligible ? 'PASS' : r.varies ? 'BELOW THRESHOLD' : 'CONSTANT VERDICT')
  );
}

const eligible = rows.filter((r) => r.eligible);
const excluded = rows.filter((r) => !r.eligible);
console.log(`\n${eligible.length}/${rows.length} intents eligible for a Wave 2 manifest.`);
for (const r of excluded) console.log(`  excluded ${r.intent}: ${r.varies ? `score ${(r.score * 100).toFixed(0)}%` : `${r.field} never varies (${r.distinct_values} distinct value)`}${r.failures.length ? ` — ${r.failures.join('; ')}` : ''}`);
if (eligible.length) console.log(`\nEligible: ${eligible.map((r) => r.intent).join(', ')}`);

if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), rows, eligible: eligible.map((r) => r.intent) }, null, 2));
  console.log(`Wrote ${JSON_OUT}`);
}

if (STRICT && excluded.length) process.exit(1);
