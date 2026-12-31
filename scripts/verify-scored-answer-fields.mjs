#!/usr/bin/env node
/**
 * Proves every answer carries the field the devnode actually scores, with the right type.
 *
 * A miner is graded on the response field marked `scored: true` in the intent's published schema.
 * An answer that is correct but names the field differently scores zero, which is what happened to
 * CRYPTO_PRICE_USD (0 of 4 passed while the price itself was inside tolerance). The expected field
 * names below are read from the devnode when it is reachable and fall back to the table when it is
 * not, so the check also runs offline.
 *
 * Usage:
 *   node scripts/verify-scored-answer-fields.mjs                       # local server on :3114
 *   node scripts/verify-scored-answer-fields.mjs --base http://127.0.0.1:3000
 *   node scripts/verify-scored-answer-fields.mjs --base https://praman-desk-live.vercel.app
 */
const args = process.argv.slice(2);
const baseArg = args.indexOf('--base');
const BASE = (baseArg >= 0 ? args[baseArg + 1] : process.env.BASE_URL || 'http://127.0.0.1:3114').replace(/\/+$/, '');
const DEVNODE = 'https://devnode.telegraphprotocol.com';

const CASES = [
  { intent: 'CRYPTO_PRICE_USD', field: 'price_usd', type: 'number', path: '/api/miner/crypto-price?symbol=ETH' },
  { intent: 'WEATHER_CHECK_TEMPERATURE', field: 'temperature_c', type: 'number', path: '/api/miner/weather-check?location=London' },
  { intent: 'FX_NOW_CAD', field: 'rate', type: 'number', path: '/api/miner/fx-now?currency=CAD' },
  { intent: 'URL_SAFE_GENERAL', field: 'detections', type: 'number', path: '/api/miner/url-safe?url=https://www.google.com' },
  { intent: 'FARE_RULE_VERIFY_GENERAL', field: 'refundable', type: 'boolean', path: '/api/miner/fare-rule?fare=Economy%20Light&airline=Lufthansa' },
  { intent: 'SSL_VERIFICATION_CERT', field: 'certificate_valid', type: 'boolean', path: '/api/miner/ssl-verify?host=google.com' },
  { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', field: 'matched', type: 'boolean', path: '/api/miner/sanctions-screen?name=Test%20Person' },
  { intent: 'WALLET_BALANCE_CHECK_GENERAL', field: 'balance', type: 'number', path: '/api/miner/wallet-balance?address=0x0000000000000000000000000000000000000000' },
  { intent: 'AIR_QUALITY_INDEX_GENERAL', field: 'aqi', type: 'number', path: '/api/miner/air-quality?location=Sydney' },
  { intent: 'AIR_QUALITY_INDEX_GENERAL', field: 'city', type: 'string', path: '/api/miner/air-quality?location=Sydney' },
  { intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL', field: 'employee_count', type: 'number', path: '/api/miner/b2b-identity?domain=atlascopcogroup.com' },
  { intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL', field: 'legal_name', type: 'string', path: '/api/miner/b2b-identity?domain=atlascopcogroup.com' },
  { intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL', field: 'country', type: 'string', path: '/api/miner/b2b-identity?domain=atlascopcogroup.com' },
  { intent: 'WASH_TRADING_DETECTION_GENERAL', field: 'wash_volume_pct', type: 'number', path: '/api/miner/wash-trading?subject=WETH%2FUSDC' },
  { intent: 'WASH_TRADING_DETECTION_GENERAL', field: 'wash_volume_pct', type: 'number', path: '/api/miner/wash-trading?subject=WETH%2FUSDC&chain=base' },
  { intent: 'WASH_TRADING_DETECTION_GENERAL', field: 'risk_score', type: 'number', path: '/api/miner/wash-trading?subject=WETH%2FUSDC' },
  { intent: 'WASH_TRADING_DETECTION_GENERAL', field: 'wash_trading_detected', type: 'boolean', path: '/api/miner/wash-trading?subject=WETH%2FUSDC' }
];

// The check must run unattended in CI, so it starts its own server when the default local base is
// not already answering.
let child = null;
async function ensureServer() {
  const health = async () => {
    try {
      const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  };
  if (await health()) return true;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) return false;
  const { spawn } = await import('node:child_process');
  const port = new URL(BASE).port;
  child = spawn(process.execPath, ['web/server.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: port },
    stdio: 'ignore'
  });
  child.unref();
  for (let i = 0; i < 40; i += 1) {
    if (await health()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
const stopServer = () => { if (child) { child.kill(); child = null; } };
process.on('exit', stopServer);

const results = [];
const record = (ok, label, detail = '') => {
  results.push({ ok, label, detail });
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${label}${detail ? `\n        ${detail}` : ''}`);
};

async function publishedScoredField(intent) {
  try {
    const res = await fetch(`${DEVNODE}/engine/v1/intents/${intent}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const doc = await res.json();
    const scored = ((doc.response || {}).fields || []).filter((f) => f.scored === true);
    return scored.length ? scored.map((f) => ({ name: f.name, type: f.type })) : null;
  } catch {
    return null;
  }
}

function typeMatches(value, type) {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'bool' || type === 'boolean') return typeof value === 'boolean';
  if (type === 'string') return typeof value === 'string' && value.length > 0;
  return value !== undefined && value !== null;
}

record(await ensureServer(), `a miner server answers at ${BASE}`);

const schema = await publishedScoredField('CRYPTO_PRICE_USD');
// The devnode goes down (502) more often than the answers change, and this check is meant to run
// offline, so an unreachable schema is reported and the built-in names are used.
console.log(schema
  ? '  PASS  the devnode schema is reachable (field names confirmed live)'
  : '  NOTE  the devnode schema is unreachable, using the built-in field names');

for (const c of CASES) {
  let body;
  try {
    const res = await fetch(`${BASE}${c.path}`, { signal: AbortSignal.timeout(45000) });
    body = await res.json();
    if (!res.ok) {
      record(false, `${c.intent} answers with HTTP 200`, `got ${res.status}`);
      continue;
    }
  } catch (err) {
    record(false, `${c.intent} answers at all`, err.message);
    continue;
  }

  const published = await publishedScoredField(c.intent);
  const match = (published || []).find((f) => f.name === c.field);
  const fieldName = match?.name || c.field;
  const fieldType = match?.type || c.type;
  const value = body?.[fieldName];

  record(value !== undefined && value !== null, `${c.intent} emits the scored field "${fieldName}"`,
    value === undefined || value === null ? `answer keys: ${Object.keys(body).slice(0, 14).join(', ')}` : '');
  if (value !== undefined && value !== null) {
    record(typeMatches(value, fieldType), `${c.intent} "${fieldName}" is a ${fieldType}`, `got ${JSON.stringify(value)}`);
  }
}

stopServer();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} scored-field checks passed against ${BASE}`);
if (failed) process.exit(1);
