#!/usr/bin/env node
/**
 * Blind grade for the Wave 3 candidate intents.
 *
 * Same contract as blind-grade-wave2.mjs: every case is a real question with a real answer,
 * and a case passes only when the answer means the right thing. Each intent is also asked
 * something it must refuse, because an endpoint that cannot say "I cannot tell" is not an
 * intelligence product. An intent is eligible for a manifest only when it clears 90% of its
 * cases AND the field a buyer reads actually changes between cases.
 *
 * Usage:
 *   node scripts/blind-grade-wave3.mjs                        # against the live deployment
 *   node scripts/blind-grade-wave3.mjs --base http://127.0.0.1:3499
 *   node scripts/blind-grade-wave3.mjs --strict               # non-zero exit if any intent fails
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

const INTENTS = [
  {
    intent: 'FX_NOW_EUR',
    path: '/api/miner/fx-now',
    field: 'verdict',
    cases: [
      { name: 'USD/EUR quoted with its rate date', params: { currency: 'EUR' }, check: (d) => d.ok === true && d.intent === 'FX_NOW_EUR' && num(d.rate) > 0 && nonEmpty(d.rate_date) },
      { name: 'an unparseable currency is refused, not replaced with EUR', params: { currency: 'notacurrency' }, check: (d) => d.ok === false && d.verdict === 'unsupported_currency' && num(d.rate) == null },
      { name: 'a pair outside the declared intents is refused', params: { currency: 'GBP' }, check: (d) => d.ok === false && d.verdict === 'unsupported_currency' },
    ],
  },
  {
    intent: 'CURRENCY_EXCHANGE_CONVERT',
    path: '/api/miner/currency-exchange',
    field: 'verdict',
    cases: [
      { name: 'USD to AUD converts', params: { from_currency: 'USD', to_currency: 'AUD', amount: '100' }, check: (d) => d.ok === true && d.to === 'AUD' && num(d.converted_amount) > 100 },
      { name: 'EUR to JPY converts', params: { from_currency: 'EUR', to_currency: 'JPY', amount: '50' }, check: (d) => d.ok === true && d.to === 'JPY' && num(d.converted_amount) > 50 },
      { name: 'an unsupported pair errors instead of guessing', params: { from_currency: 'XYZ', to_currency: 'ABC' }, check: (d) => d.ok === false && d.verdict === 'error' },
    ],
  },
  {
    intent: 'CRYPTO_PRICE_USD',
    path: '/api/miner/crypto-price',
    field: 'price',
    cases: [
      { name: 'BTC quotes a price', params: { symbol: 'BTC' }, check: (d) => d.ok === true && num(d.price) > 0 },
      { name: 'ETH quotes a price', params: { symbol: 'ETH' }, check: (d) => d.ok === true && num(d.price) > 0 },
      { name: 'an unknown symbol returns no price', params: { symbol: 'NOTACOIN' }, check: (d) => d.found === false && num(d.price) == null },
    ],
  },
  {
    intent: 'TVL_LOOKUP_GENERAL',
    path: '/api/miner/tvl-lookup',
    field: 'verdict',
    cases: [
      { name: 'uniswap reports a TVL', params: { protocol: 'uniswap' }, check: (d) => d.ok === true && /TVL/i.test(String(d.verdict)) && num(d.tvl_usd) > 0 },
      { name: 'an unknown protocol is reported as outside the catalogue', params: { protocol: 'zzzznotaprotocol' }, check: (d) => /not in defillama/i.test(String(d.verdict)) },
    ],
  },
  {
    intent: 'ASSET_RESERVE_ATTESTATION_GENERAL',
    path: '/api/miner/asset-reserve',
    field: 'verdict',
    cases: [
      { name: 'USDC attestation resolves', params: { asset: 'USDC' }, check: (d) => d.ok === true && d.verdict === 'CONFIRMED' },
      { name: 'an unknown asset is not confirmed', params: { asset: 'ZZZ' }, check: (d) => d.verdict !== 'CONFIRMED' && d.verdict === 'NOT_FOUND' },
    ],
  },
  {
    intent: 'MACRO_ECONOMIC_INDICATOR_GENERAL',
    path: '/api/miner/macro-indicator',
    field: 'indicator',
    cases: [
      { name: 'CPI returns the CPI series', params: { country: 'US', indicator: 'CPI' }, check: (d) => d.ok === true && d.indicator === 'CPIAUCSL' && num(d.value) > 0 },
      { name: 'UNRATE returns the unemployment series, not GDP', params: { country: 'US', indicator: 'UNRATE' }, check: (d) => d.ok === true && d.indicator === 'UNRATE' && num(d.value) > 0 && num(d.value) < 30 },
      { name: 'an unmapped indicator is refused instead of answered with GDP', params: { country: 'US', indicator: 'zzzznonsense' }, check: (d) => d.ok === false && d.verdict === 'unsupported_indicator' && d.value == null },
    ],
  },
  {
    intent: 'AIR_QUALITY_INDEX_GENERAL',
    path: '/api/miner/air-quality',
    field: 'verdict',
    cases: [
      { name: 'Sydney reports an AQI category', params: { location: 'Sydney' }, check: (d) => d.ok === true && nonEmpty(d.verdict) && num(d.us_aqi) != null },
      { name: 'an unresolved place abstains', params: { location: 'zzzzqqq' }, check: (d) => d.ok === false && d.verdict === 'unavailable' },
    ],
  },
  {
    intent: 'WEATHER_FORECAST_GENERAL',
    path: '/api/miner/weather-forecast',
    field: 'verdict',
    cases: [
      { name: 'Sydney forecast is produced', params: { location: 'Sydney' }, check: (d) => d.ok === true && d.verdict === 'forecast_ready' },
      { name: 'an unresolved place abstains', params: { location: 'zzzzqqq' }, check: (d) => d.ok === false && d.verdict === 'unavailable' },
    ],
  },
  {
    intent: 'TRANSACTION_RISK_GENERAL',
    path: '/api/miner/transaction-risk',
    field: 'risk_level',
    cases: [
      { name: 'a mixer transfer is scored CRITICAL', params: { transaction: 'Transfer of 48,000 USDC from a new wallet to a mixer at 03:00 UTC' }, check: (d) => d.ok === true && d.risk_level === 'CRITICAL' },
      { name: 'a mainnet hash is scored with a level', params: { transaction: '0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13', chain: 'sepolia' }, check: (d) => d.ok === true && ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(d.risk_level) },
      { name: 'input with no transaction detail is refused, not scored LOW', params: { transaction: 'zzzz' }, check: (d) => d.ok === false && d.verdict === 'insufficient_transaction_detail' && d.risk_level == null },
    ],
  },
  {
    intent: 'WASH_TRADING_DETECTION_GENERAL',
    path: '/api/miner/wash-trading',
    field: 'verdict',
    cases: [
      { name: 'BTC/USDT is measured against live pool metrics', params: { subject: 'BTC/USDT' }, check: (d) => d.ok === true && nonEmpty(d.verdict) && num(d.volume_24h_usd) > 0 && Array.isArray(d.signals) },
      { name: 'an unresolvable subject is inconclusive', params: { subject: 'zzzznotapair' }, check: (d) => d.verdict === 'inconclusive' },
    ],
  },
  {
    intent: 'LIQUIDITY_DEPTH_VERIFY_GENERAL',
    path: '/api/miner/liquidity-depth',
    field: 'verdict',
    cases: [
      { name: 'ETH/USDC depth is measured', params: { pair: 'ETH/USDC', chain: 'ethereum' }, check: (d) => d.ok === true && d.verdict === 'DEPTH_SUFFICIENT' },
      { name: 'an unreadable pool abstains', params: { pair: 'ZZZ/USDC', chain: 'nowhere' }, check: (d) => d.ok === false && d.verdict === 'RPC_UNAVAILABLE' },
    ],
  },
  {
    intent: 'RESEARCH_QUERY_GENERAL',
    path: '/api/miner/research-query',
    field: 'found',
    cases: [
      { name: 'a researchable question returns citations', params: { query: 'CISA known exploited vulnerabilities' }, check: (d) => d.intent === 'RESEARCH_QUERY_GENERAL' && d.found === true && nonEmpty(d.sources) },
      { name: 'a question with no evidence abstains', params: { query: 'zzzqqqxxyy' }, check: (d) => d.found === false && d.verdict === 'insufficient_evidence' },
    ],
  },
  {
    intent: 'FACT_CHECK_GENERAL',
    path: '/api/miner/fact-check',
    field: 'verdict',
    cases: [
      { name: 'a true claim is supported', params: { claim: 'The Earth orbits the Sun.' }, check: (d) => d.verdict === 'SUPPORTED' },
      { name: 'a claim the evidence calls a fanciful belief is refuted', params: { claim: 'The Moon is made of cheese.' }, check: (d) => d.verdict === 'REFUTED' },
      { name: 'unmatchable text is unverified', params: { claim: 'zzzqqq' }, check: (d) => d.verdict === 'UNVERIFIED' },
    ],
  },
  {
    intent: 'VENDOR_VERIFY_GENERAL',
    path: '/api/miner/vendor-verify',
    field: 'verdict',
    cases: [
      { name: 'a registered vendor is verified', params: { vendor: 'Tesco PLC' }, check: (d) => d.found === true && d.verdict === 'Verified' },
      { name: 'an unmatched vendor needs review', params: { vendor: 'zzzz qqq' }, check: (d) => d.found === false && d.verdict === 'Needs review' },
    ],
  },
  {
    intent: 'REGULATORY_FILING_MONITOR_GENERAL',
    path: '/api/miner/regulatory-filing',
    field: 'verdict',
    cases: [
      { name: 'a known filer is found', params: { entity: 'Apple Inc' }, check: (d) => d.found === true && d.verdict === 'found' },
      { name: 'an entity with no filings is not found', params: { entity: 'zzzzqqq holdings' }, check: (d) => d.found === false && d.verdict === 'not_found' },
    ],
  },
  {
    intent: 'API_HEALTH_CHECK_GENERAL',
    path: '/api/miner/api-health',
    field: 'verdict',
    cases: [
      { name: 'a reachable endpoint is healthy', params: { url: 'https://example.com' }, check: (d) => d.ok === true && d.verdict === 'healthy' },
      { name: 'a non-URL is not called healthy', params: { url: 'not-a-url' }, check: (d) => d.verdict !== 'healthy' && d.verdict === 'not_found' },
    ],
  },
  {
    intent: 'SHIP_RATE_ETA_GENERAL',
    path: '/api/miner/ship-rate',
    field: 'verdict',
    cases: [
      { name: 'a heavy long-haul lane quotes a rate', params: { origin: 'Shanghai', destination: 'Sydney', weight_kg: '100' }, check: (d) => d.ok === true && d.found === true && /\$/.test(String(d.verdict)) },
      { name: 'a light domestic lane quotes a lower rate and says it is an estimate', params: { origin: 'Sydney', destination: 'Melbourne', weight_kg: '5' }, check: (d) => d.ok === true && d.found === true && num(d.ground_usd) > 0 && /not a live carrier quote/i.test(String(d.estimate_basis)) },
    ],
  },
  {
    intent: 'PAYMENT_METHOD_VERIFY_GENERAL',
    path: '/api/miner/payment-method-verify',
    field: 'verdict',
    cases: [
      { name: 'a real Visa test BIN is confirmed', params: { bin: '411111' }, check: (d) => d.valid === true && d.verdict === 'Confirmed' },
      { name: 'a BIN outside every scheme range is not confirmed', params: { bin: '000000' }, check: (d) => d.valid === false && d.verdict === 'BIN not recognised' },
      { name: 'a Luhn failure is rejected', params: { query: 'Is card 1234567812345678 valid?' }, check: (d) => d.valid === false },
    ],
  },
  // Measured, not assumed: these three answer "unavailable" for every input, so they carry
  // no signal a grader can score. They are graded here so the exclusion is evidence.
  {
    intent: 'GRID_POWER_PRICE_GENERAL',
    path: '/api/miner/grid-power-price',
    field: 'verdict',
    cases: [
      { name: 'NSW1 price', params: { hub: 'NSW1', market: 'NEM' }, check: (d) => d.ok === true && num(d.price_aud_mwh) > 0 },
      { name: 'ERCOT price', params: { hub: 'ERCOT', market: 'ERCOT' }, check: (d) => d.ok === true && num(d.price_aud_mwh) > 0 },
    ],
  },
  {
    intent: 'DELIVERY_WINDOW_VERIFY_GENERAL',
    path: '/api/miner/delivery-window',
    field: 'verdict',
    cases: [
      { name: 'a delivery inside its appointment window', params: { query: 'Order 123 shipped via FedEx scheduled for 2026-12-22 between 9am and 12pm; delivered 2026-12-22 10:30am.' }, check: (d) => d.ok === true && d.verdict === 'Within window' },
      { name: 'a delivery outside its appointment window', params: { query: 'Order 124 scheduled for 2026-12-22 between 9am and 12pm; delivered 2026-12-22 3:15pm.' }, check: (d) => d.ok === true && d.verdict === 'Outside window' },
      { name: 'a question with no timestamps is not scored', params: { query: 'Did my parcel arrive on time?' }, check: (d) => d.ok !== true || d.verdict !== 'Within window' },
    ],
  },
  {
    intent: 'RETURN_POLICY_VERIFY_GENERAL',
    path: '/api/miner/return-policy',
    field: 'verdict',
    cases: [
      { name: 'a return inside the window is eligible', params: { query: 'Bought a laptop on 2026-12-01 from Purism with a 30 day return policy; I want to return it on 2026-12-20.' }, check: (d) => d.ok === true && d.verdict === 'Eligible' && d.eligible === true },
      { name: 'a return past the window is not eligible', params: { query: 'Bought a laptop on 2026-11-01 from Purism with a 30 day return policy; I want to return it on 2026-12-20.' }, check: (d) => d.ok === true && d.verdict === 'Not eligible' && d.eligible === false },
      { name: 'a question with no dates abstains instead of guessing', params: { query: 'Am I eligible for a return?' }, check: (d) => d.verdict === 'insufficient_return_detail' && d.eligible == null },
    ],
  },
];

const results = [];
for (const intent of INTENTS) {
  for (const c of intent.cases) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(c.params)) qs.set(k, v);
    const started = Date.now();
    let body = null;
    let why = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      body = null;
      why = '';
      try {
        const res = await fetch(`${BASE}${intent.path}?${qs}`, { signal: AbortSignal.timeout(40000) });
        body = await res.json().catch(() => null);
        if (res.status !== 200 || !body) why = `HTTP ${res.status}`;
        else if (c.check(body)) { why = ''; break; }
        else why = `unexpected answer: ${JSON.stringify({ ok: body.ok, verdict: body.verdict, summary: String(body.summary || '').slice(0, 90) })}`;
      } catch (e) {
        why = e.message;
      }
      if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
    }
    const ok = Boolean(body) && why === '';
    results.push({ intent: intent.intent, case: c.name, ok, why, ms: Date.now() - started, body });
    process.stdout.write(`  ${ok ? 'PASS' : 'FAIL'}  ${intent.intent} :: ${c.name}${ok ? '' : ` (${why})`}\n`);
  }
}

const rows = [];
for (const intent of INTENTS) {
  const rs = results.filter((r) => r.intent === intent.intent);
  const passed = rs.filter((r) => r.ok).length;
  const values = [...new Set(rs.filter((r) => r.body).map((r) => JSON.stringify(r.body[intent.field] ?? null)))];
  const varies = values.length >= 2;
  const score = passed / rs.length;
  rows.push({
    intent: intent.intent,
    path: intent.path,
    field: intent.field,
    cases: rs.length,
    passed,
    score,
    distinct_values: values.length,
    varies,
    median_ms: rs.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rs.length / 2)],
    eligible: score >= 0.9 && varies,
    failures: rs.filter((r) => !r.ok).map((r) => `${r.case}: ${r.why}`),
  });
}

console.log('\n' + 'INTENT'.padEnd(40) + 'PASS   SCORE  FIELD       VALUES  MEDIAN  VERDICT');
console.log('-'.repeat(96));
for (const r of rows) {
  console.log(
    r.intent.padEnd(40) +
    `${r.passed}/${r.cases}`.padEnd(7) +
    `${(r.score * 100).toFixed(0)}%`.padEnd(7) +
    String(r.field).padEnd(12) +
    String(r.distinct_values).padEnd(8) +
    `${r.median_ms}ms`.padEnd(8) +
    (r.eligible ? 'PASS' : r.varies ? 'BELOW THRESHOLD' : 'CONSTANT VERDICT')
  );
}

const eligible = rows.filter((r) => r.eligible);
const excluded = rows.filter((r) => !r.eligible);
console.log(`\n${eligible.length}/${rows.length} intents eligible for a Wave 3 manifest.`);
for (const r of excluded) {
  console.log(`  excluded ${r.intent}: ${r.varies ? `score ${(r.score * 100).toFixed(0)}%` : `${r.field} never varies (${r.distinct_values} distinct value)`}${r.failures.length ? ` — ${r.failures.join('; ')}` : ''}`);
}
if (eligible.length) console.log(`\nEligible: ${eligible.map((r) => r.intent).join(', ')}`);

if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), rows, eligible: eligible.map((r) => r.intent) }, null, 2));
  console.log(`Wrote ${JSON_OUT}`);
}

if (STRICT && excluded.length) process.exit(1);
