import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wmoCondition, WMO_CODES } from './lib/wmo-weather-codes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const builder = fs.readFileSync(path.join(rootDir, 'scripts', 'build-evalpool-weather.mjs'), 'utf8');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

check('every code in the WMO table has its own label', () => {
  assert(WMO_CODES.size === 28, `expected 28 codes, got ${WMO_CODES.size}`);
  const labels = new Set(WMO_CODES.values());
  assert(labels.size === WMO_CODES.size, 'two codes share a label');
  return `${WMO_CODES.size} codes`;
});

check('the labels match the codes Open-Meteo publishes', () => {
  const expected = { 0: 'clear sky', 3: 'overcast', 45: 'fog', 61: 'slight rain', 75: 'heavy snow fall', 95: 'thunderstorm', 99: 'thunderstorm with heavy hail' };
  for (const [code, label] of Object.entries(expected)) {
    assert(wmoCondition(Number(code)) === label, `code ${code} reads "${wmoCondition(Number(code))}"`);
  }
  return 'spot checks agree';
});

check('a code outside the table says so instead of inventing a condition', () => {
  assert(wmoCondition(42) === 'unmapped WMO code 42', `code 42 reads "${wmoCondition(42)}"`);
  assert(wmoCondition(null) === 'not reported', 'a missing code was turned into a condition');
  assert(wmoCondition(undefined) === 'not reported', 'an undefined code was turned into a condition');
  assert(wmoCondition('61') === 'slight rain', 'a numeric string was not accepted');
  return 'honest fallback';
});

check('the builder asks the archive for precipitation and the weather code', () => {
  assert(/daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code/.test(builder),
    'the request does not ask for precipitation_sum and weather_code');
  assert(/precipitation_mm: rain/.test(builder), 'provenance does not record precipitation');
  assert(/weather_code: code/.test(builder), 'provenance does not record the WMO code');
  assert(/condition \$\{condition\}/.test(builder), 'the answer does not state the condition');
  return 'two declared fields now filled from the record';
});

console.log(`\n${passed}/${passed + failed} weather condition checks passed`);
if (failed > 0) process.exit(1);
