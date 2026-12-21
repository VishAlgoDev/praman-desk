#!/usr/bin/env node
/**
 * Blind grade for additional already-live intents, to find more that deserve an
 * isolated one-intent manifest.
 *
 * Cases are graded on the value that decides the answer (a verdict, a CVSS score, an
 * active flag), never on HTTP status. Network-dependent intents are marked so a flaky
 * upstream is reported as such rather than as a wrong answer.
 *
 * Usage:
 *   PRAMAN_BASE=http://127.0.0.1:3499 node scripts/blind-grade-extras.mjs
 *   node scripts/blind-grade-extras.mjs --json out.json
 */
const BASE = (process.env.PRAMAN_BASE || 'https://praman-desk-live.vercel.app').replace(/\/$/, '');
const args = process.argv.slice(2);
const flag = (n, d = null) => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : d; };
const JSON_OUT = flag('json');
const READY_AT = 0.94;
const TIMEOUT_MS = Number(flag('timeout', 30000));

const sla = (id, question, expectVerdict) => ({
  id, params: { question }, expect: { field: 'verdict', value: expectVerdict }, network: false,
});

const SLA_CASES = [
  sla('S1', 'A support ticket promised a 4 hour response; the actual response took 6 hours.', 'BREACH'),
  sla('S2', 'The vendor promised a 2 hour response; the first reply came after 5 hours.', 'BREACH'),
  sla('S3', 'A 99.9% uptime promise was met with 99.5% actual uptime over the month.', 'BREACH'),
  sla('S4', 'The SLA promised delivery within 48 hours; delivery took 72 hours.', 'BREACH'),
  sla('S5', 'The contract promised 99.9% uptime; actual uptime was 99.95%.', 'COMPLIANT'),
  sla('S6', 'A 4 hour response promise was met with a 3 hour response.', 'COMPLIANT'),
  sla('S7', 'The SLA promised a 24 hour fix; the fix landed in 18 hours.', 'COMPLIANT'),
  sla('S8', 'A 30 minute resolution target was met in 25 minutes.', 'COMPLIANT'),
];

const cve = (id, cveId, cvss, severity) => ({
  id, params: { cve_id: cveId },
  expect: { field: 'cvss', value: cvss, altField: 'severity', altValue: severity },
  network: true,
});

const CVE_CASES = [
  cve('C1', 'CVE-2021-44228', 10, 'CRITICAL'),
  cve('C2', 'CVE-2014-0160', 7.5, 'HIGH'),
  cve('C3', 'CVE-2017-0144', 8.1, 'HIGH'),
  cve('C4', 'CVE-2023-4863', 8.8, 'HIGH'),
  cve('C5', 'CVE-2019-0708', 9.8, 'CRITICAL'),
  cve('C6', 'CVE-2018-1002105', 9.8, 'CRITICAL'),
];

const corp = (id, company, active) => ({
  id, params: { question: `Is ${company} an active company?` },
  expect: { field: 'active', value: active }, network: true,
});

const CORP_CASES = [
  corp('R1', 'Siemens AG', true),
  corp('R2', 'Volkswagen AG', true),
  corp('R3', 'Apple Inc', true),
  corp('R4', 'Nokia Oyj', true),
];

/** ssl-verify reports transport success in verdict, so the outcome is graded from the text. */
const ssl = (id, host, valid) => ({
  id, params: { host }, expect: { text: valid ? /SSL\/TLS VALID/i : /SSL\/TLS INVALID/i }, network: true,
});

const SSL_CASES = [
  ssl('T1', 'google.com', true),
  ssl('T2', 'cloudflare.com', true),
  ssl('T3', 'expired.badssl.com', false),
  ssl('T4', 'self-signed.badssl.com', false),
];

const INTENTS = [
  { intent: 'SLA_COMPLIANCE_GENERAL', endpoint: '/api/miner/sla-compliance', cases: SLA_CASES },
  { intent: 'CVE_LOOKUP_CVSS', endpoint: '/api/miner/cve-lookup', cases: CVE_CASES },
  { intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL', endpoint: '/api/miner/corporate-registry', cases: CORP_CASES },
  { intent: 'SSL_VERIFICATION_CERT', endpoint: '/api/miner/ssl-verify', cases: SSL_CASES },
];

async function call(endpoint, params) {
  const url = new URL(BASE + endpoint);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) return { error: `HTTP ${res.status}` };
    return { body };
  } catch (e) {
    return { error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

function grade(c, body) {
  const e = c.expect;
  if (e.text) {
    const text = `${body.answer || ''} ${body.summary || ''}`;
    return { ok: e.text.test(text), got: String(body.verdict) };
  }
  const got = body[e.field];
  let ok = typeof got === 'number'
    ? Math.abs(got - e.value) < 0.11
    : String(got).toLowerCase() === String(e.value).toLowerCase();
  if (!ok && e.altField) ok = String(body[e.altField] ?? '').toLowerCase() === String(e.altValue).toLowerCase();
  return { ok, got };
}

const rows = [];
const detail = [];
for (const { intent, endpoint, cases } of INTENTS) {
  let hits = 0;
  let graded = 0;
  let errors = 0;
  for (const c of cases) {
    const { body, error } = await call(endpoint, c.params);
    if (error) {
      errors += 1;
      detail.push({ intent, id: c.id, error });
      continue;
    }
    graded += 1;
    const g = grade(c, body);
    if (g.ok) hits += 1;
    detail.push({ intent, id: c.id, ok: g.ok, got: g.got, want: c.expect.value ?? String(c.expect.text) });
  }
  const score = graded ? hits / graded : 0;
  rows.push({
    intent, endpoint, graded, hits, errors,
    accuracy: Number(score.toFixed(4)),
    network: cases.some((c) => c.network),
    ready: graded > 0 && score >= READY_AT && errors === 0,
  });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nBlind grade (extras) against ${BASE}\n`);
console.log(`${pad('intent', 36)} ${pad('graded', 7)} ${pad('accuracy', 9)} ${pad('errors', 7)} ${pad('network', 8)} result`);
console.log('-'.repeat(80));
for (const r of rows) {
  console.log(`${pad(r.intent, 36)} ${pad(`${r.hits}/${r.graded}`, 7)} ${pad(`${(r.accuracy * 100).toFixed(0)}%`, 9)} ${pad(r.errors, 7)} ${pad(r.network ? 'yes' : 'no', 8)} ${r.ready ? 'READY' : 'NOT READY'}`);
}
const ready = rows.filter((r) => r.ready).map((r) => r.intent);
console.log(`\n${ready.length}/${rows.length} extra intents clear ${(READY_AT * 100).toFixed(0)}%:`);
console.log(ready.length ? ready.map((r) => `  - ${r}`).join('\n') : '  (none)');
const failed = detail.filter((d) => !d.ok);
if (failed.length) {
  console.log('\nfailures:');
  for (const f of failed) console.log(`  ${f.intent} ${f.id}: got ${JSON.stringify(f.got)} want ${JSON.stringify(f.want)}${f.error ? ` (${f.error})` : ''}`);
}
console.log('\nNothing is registered by this script. It only measures.');

if (JSON_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), rows, detail }, null, 2) + '\n');
  console.log(`detail written to ${JSON_OUT}`);
}
process.exit(ready.length === rows.length ? 0 : 1);
