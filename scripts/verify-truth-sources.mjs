#!/usr/bin/env node
/**
 * Validates Telegraph truth sources against the published admission rules
 * (anjoman.ai/docs/scoring/contribute-evaluation-data) and, with --live, calls
 * every endpoint to prove it returns a readable numeric answer.
 *
 * Writes eval/truth-sources/upload/<intent>.jsonl, one signed-ready row per
 * intent, for upload through the Anjoman Evaluate flow.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'eval/truth-sources';
const OUT = path.join(DIR, 'upload');
const LIVE = process.argv.includes('--live');
const MAX_BYTES = 32 * 1024;
const MAX_ENDPOINTS = 32;

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i;
const PRIVATE_IP = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?$)/;

function checkHost(baseUrl) {
  let u;
  try {
    u = new URL(baseUrl);
  } catch {
    return 'base_url is not an absolute URL';
  }
  if (u.protocol !== 'https:') return 'base_url must be https';
  if (u.username || u.password) return 'base_url must not embed credentials';
  if (PRIVATE_HOST.test(u.hostname) || PRIVATE_IP.test(u.hostname)) return 'base_url must be a public host';
  return null;
}

// Sample values for required params so --live can exercise every endpoint.
const SAMPLES = {
  latitude: '51.5072',
  longitude: '-0.1276',
  from: 'USD',
  to: 'EUR',
  amount: '100',
  pair: 'ETHUSD',
  currency: 'EUR',
  ticker: 'AAPL',
  location: 'London',
  query: 'protein folding',
  cveId: 'CVE-2021-44228',
  'filter[entity.legalName]': 'Apple Inc',
  name: 'example.com',
};

function buildUrl(doc, ep) {
  const u = new URL(doc.base_url + ep.external_path);
  for (const group of Object.values(ep.params || {})) {
    for (const p of group?.required || []) {
      if (!u.searchParams.has(p.name) && SAMPLES[p.name] !== undefined) {
        u.searchParams.set(p.name, SAMPLES[p.name]);
      }
    }
  }
  return u.toString();
}

function findNumber(intent, body) {
  if (/^FX_NOW_/.test(intent)) {
    const code = intent.replace('FX_NOW_', '');
    const v = body?.rates?.[code];
    if (Number.isFinite(Number(v))) return { value: Number(v), via: `rates.${code}` };
    return null;
  }
  if (intent === 'CURRENCY_EXCHANGE_CONVERT') {
    for (const [k, v] of Object.entries(body?.rates || {})) {
      if (Number.isFinite(Number(v))) return { value: Number(v), via: `rates.${k}` };
    }
    return null;
  }
  if (intent === 'CRYPTO_PRICE_USD') {
    const first = Object.values(body?.result || {})[0];
    const v = first?.c?.[0];
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'result.<pair>.c[0]' };
    return null;
  }
  if (intent === 'WEATHER_CHECK_TEMPERATURE') {
    const v = body?.current?.temperature_2m;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'current.temperature_2m' };
    return null;
  }
  if (intent === 'AIR_QUALITY_INDEX_GENERAL') {
    const v = body?.current?.us_aqi;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'current.us_aqi' };
    return null;
  }
  if (intent === 'MACRO_ECONOMIC_INDICATOR_GENERAL') {
    const v = Array.isArray(body) ? body[1]?.[0]?.value : null;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: '[1][0].value' };
    return null;
  }
  if (intent === 'ACADEMIC_SEARCH_GENERAL') {
    const v = body?.message?.['total-results'];
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'message.total-results' };
    return null;
  }
  if (intent === 'CVE_LOOKUP_CVSS') {
    const cve = body?.vulnerabilities?.[0]?.cve;
    const v31 = cve?.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore;
    const v2 = cve?.metrics?.cvssMetricV2?.[0]?.cvssData?.baseScore;
    if (Number.isFinite(Number(v31))) return { value: Number(v31), via: 'metrics.cvssMetricV31[0].cvssData.baseScore' };
    if (Number.isFinite(Number(v2))) return { value: Number(v2), via: 'metrics.cvssMetricV2[0].cvssData.baseScore' };
    return null;
  }
  if (intent === 'TVL_LOOKUP_GENERAL') {
    const v = typeof body === 'number' ? body : body?.tvl_usd;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'body (bare number)' };
    return null;
  }
  if (intent === 'WEATHER_FORECAST_GENERAL') {
    const v = body?.daily?.temperature_2m_max?.[0];
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'daily.temperature_2m_max[0]' };
    return null;
  }
  if (intent === 'FINANCIAL_DATA_GENERAL') {
    const v = body?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'chart.result[0].meta.regularMarketPrice' };
    return null;
  }
  if (intent === 'ASSET_RESERVE_ATTESTATION_GENERAL') {
    const usdc = (body?.peggedAssets || []).find((a) => a?.symbol === 'USDC');
    const v = usdc?.circulating?.peggedUSD;
    if (Number.isFinite(Number(v))) return { value: Number(v), via: 'peggedAssets[USDC].circulating.peggedUSD' };
    return null;
  }
  if (intent === 'DNS_RECORD_LOOKUP_GENERAL' || intent === 'EMAIL_SECURITY_GENERAL') {
    const answers = Array.isArray(body?.Answer) ? body.Answer : [];
    return { value: answers.length, via: 'Answer.length' };
  }
  if (intent === 'CORPORATE_REGISTRY_LOOKUP_GENERAL') {
    const v = body?.data?.[0]?.attributes?.registration?.validatedAs;
    if (v !== undefined && v !== null && String(v).trim() !== '' && Number.isFinite(Number(v))) {
      return { value: Number(v), via: 'data[0].attributes.registration.validatedAs' };
    }
    return null;
  }
  return null;
}

const files = fs.existsSync(DIR)
  ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  : [];

if (files.length === 0) {
  console.error(`FAIL  no truth source documents found in ${DIR}`);
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
const rows = [];

for (const file of files) {
  const full = path.join(DIR, file);
  const raw = fs.readFileSync(full, 'utf8');
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    record(false, `${file}: parse`, e.message);
    continue;
  }

  const sizeOk = Buffer.byteLength(raw) <= MAX_BYTES;
  record(sizeOk, `${file}: size under 32 KB`, `${Buffer.byteLength(raw)} bytes`);

  record(doc.version === '1', `${file}: version`, String(doc.version));
  record(doc.kind === 'miner', `${file}: kind`, String(doc.kind));
  record(typeof doc.slug === 'string' && doc.slug.length > 0, `${file}: slug`, doc.slug);
  record(typeof doc.protocol === 'string' && doc.protocol.length > 0, `${file}: protocol`, doc.protocol);
  record(typeof doc.name === 'string' && doc.name.length > 0, `${file}: name`, doc.name);
  record(doc.auth?.type === 'none', `${file}: keyless (auth.type none)`, String(doc.auth?.type));

  const hostErr = checkHost(doc.base_url || '');
  record(!hostErr, `${file}: public https base_url`, hostErr || doc.base_url);

  const eps = Array.isArray(doc.endpoints) ? doc.endpoints : [];
  record(eps.length > 0 && eps.length <= MAX_ENDPOINTS, `${file}: endpoint count`, `${eps.length}`);
  record(eps.every((e) => e.method === 'GET'), `${file}: GET only`, eps.map((e) => e.method).join(','));
  record(
    eps.every((e) => typeof e.external_path === 'string' && e.external_path.startsWith('/')),
    `${file}: external_path is a path`,
    eps.map((e) => e.external_path).join(' '),
  );

  const declared = new Set(doc.semantics?.supported_intents || []);
  record(declared.size > 0, `${file}: semantics.supported_intents`, [...declared].join(','));

  const listed = new Set();
  for (const ep of eps) {
    for (const i of ep.intents || []) if (i !== '*') listed.add(i);
  }
  const uncovered = [...declared].filter((i) => !listed.has(i));
  record(
    uncovered.length === 0,
    `${file}: every declared intent is listed by an endpoint`,
    uncovered.length ? `missing: ${uncovered.join(',')}` : [...listed].join(','),
  );

  const intent = [...declared][0];

  if (LIVE) {
    for (const ep of eps) {
      const url = buildUrl(doc, ep);
      try {
        const res = await fetch(url, { headers: { 'user-agent': 'praman-truth-source-check/1.0' }, signal: AbortSignal.timeout(20000) });
        const text = await res.text();
        if (!res.ok) {
          record(false, `${file}: live ${intent}`, `HTTP ${res.status} ${url}`);
          continue;
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          record(false, `${file}: live ${intent}`, `non-JSON response from ${url}`);
          continue;
        }
        const hit = findNumber(intent, body);
        record(
          Boolean(hit),
          `${file}: live ${intent}`,
          hit ? `${hit.value} via ${hit.via}` : `no readable numeric answer in ${url}`,
        );
      } catch (e) {
        record(false, `${file}: live ${intent}`, `${e.name}: ${e.message}`);
      }
    }
  }

  const clash = rows.find((r) => r.intent === intent);
  record(!clash, `${file}: intent claimed once`, clash ? `${intent} is already declared by another document; the upload row would be overwritten` : intent);
  rows.push({ intent, row: { label_kind: 'truth_source', source: doc } });
}

for (const { intent, row } of rows) {
  const target = path.join(OUT, `${intent}.jsonl`);
  fs.writeFileSync(target, JSON.stringify(row) + '\n');
}

// The bundle is the single file that gets uploaded. It must be exactly the
// per-intent rows, nothing stale and nothing twice.
const BUNDLE = path.join(DIR, 'upload-bundle-21.jsonl');
const BUNDLE_ROWS = 21;
if (!fs.existsSync(BUNDLE)) {
  record(false, 'upload bundle exists', `${BUNDLE} is missing`);
} else {
  const lines = fs.readFileSync(BUNDLE, 'utf8').split('\n').filter((l) => l.trim());
  record(lines.length === BUNDLE_ROWS, 'upload bundle holds exactly 21 rows', `${lines.length} rows`);
  let bundleRows = [];
  try {
    bundleRows = lines.map((l) => JSON.parse(l));
  } catch (e) {
    record(false, 'upload bundle is valid JSONL', e.message);
  }
  const bundleIntents = bundleRows.map((r) => r?.source?.semantics?.supported_intents?.[0]);
  record(new Set(bundleIntents).size === bundleRows.length, 'no intent appears twice in the bundle', `${new Set(bundleIntents).size} distinct of ${bundleRows.length}`);
  record(bundleRows.every((r) => r?.source?.auth?.type === 'none'), 'every bundled row is auth.type "none"');
  record(bundleRows.every((r) => String(r?.source?.base_url || '').startsWith('https://')), 'every bundled base_url is https');
  record(bundleRows.every((r) => (r?.source?.endpoints || []).every((e) => (e.method || 'GET').toUpperCase() === 'GET')), 'every bundled endpoint is GET');
  record(!bundleIntents.includes('ACADEMIC_SEARCH_GENERAL'), 'the excluded intent stays out of the bundle');
  const perIntent = new Set(rows.map((r) => r.intent));
  record(bundleIntents.every((i) => perIntent.has(i)), 'every bundled intent has a current per-intent row');
  const stale = bundleRows.filter((r) => {
    const intent = r?.source?.semantics?.supported_intents?.[0];
    const file = path.join(OUT, `${intent}.jsonl`);
    if (!fs.existsSync(file)) return true;
    const current = JSON.parse(fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim())[0]);
    return JSON.stringify(current) !== JSON.stringify(r);
  });
  record(stale.length === 0, 'the bundle matches the per-intent rows byte for byte', stale.length ? `${stale.length} stale row(s)` : 'no drift');
}

if (LIVE && fs.existsSync(BUNDLE)) {
  const liveRows = fs.readFileSync(BUNDLE, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  for (const r of liveRows) {
    const src = r.source || {};
    const intent = src?.semantics?.supported_intents?.[0] || '?';
    const ep = (src.endpoints || [])[0] || {};
    const ext = ep.external_path || ep.path || '';
    let url;
    try { url = buildUrl(src, ep); } catch { record(false, `live redirect ${intent}`, 'unbuildable URL'); continue; }
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'praman-desk/1.0 truth-source-check' }, signal: AbortSignal.timeout(15000) });
      let shown = String(url);
      try { const u = new URL(String(url)); shown = `${u.host}${u.pathname}`; } catch {}
      record(res.status < 300 || res.status === 304, `live redirect ${intent}`, `${res.status} from ${shown}`);
    } catch (e) {
      record(false, `live redirect ${intent}`, e.message);
    }
  }
}

let failed = 0;
for (const r of results) {
  if (r.ok) {
    console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  }
}

console.log(`\n${results.length - failed}/${results.length} checks passed${LIVE ? ' (live)' : ' (structural)'}`);
console.log(`upload rows written to ${OUT}/: ${rows.map((r) => r.intent).join(', ')}`);
process.exit(failed === 0 ? 0 : 1);
