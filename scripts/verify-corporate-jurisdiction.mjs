#!/usr/bin/env node
/**
 * Jurisdiction normalisation checks for the corporate registry.
 *
 * A caller that says "Washington, US" must get a registry answer, not a demand for "US-WA". The
 * registry answer carries the caller's own jurisdiction back in the ISO 3166-2 form GLEIF
 * publishes, and a two-letter part is read as a subdivision only when the caller's country
 * qualifier makes that reading unambiguous.
 *
 * Usage:
 *   node scripts/verify-corporate-jurisdiction.mjs          # unit checks
 *   node scripts/verify-corporate-jurisdiction.mjs --live   # also confirm GLEIF's own format
 */
import { normalizeJurisdictionIso31662, resolveJurisdictionCountryCode } from '../src/handlers.mjs';

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

console.log('normalizeJurisdictionIso31662');
const iso = normalizeJurisdictionIso31662;
for (const [input, expected] of [
  ['Washington, US', 'US-WA'],
  ['Washington, USA', 'US-WA'],
  ['Washington, United States', 'US-WA'],
  ['Washington', 'US-WA'],
  ['washington, us', 'US-WA'],
  ['Washington, DC', 'US-DC'],
  ['Washington DC', 'US-DC'],
  ['New York, NY, US', 'US-NY'],
  ['Los Angeles, CA, US', 'US-CA'],
  ['Ontario, CA', 'CA-ON'],
  ['Ontario', 'CA-ON'],
  ['US-WA', 'US-WA'],
  ['us-wa', 'US-WA'],
  ['DE-BW', 'DE-BW'],
]) {
  check(`"${input}" -> ${expected}`, () => equal(iso(input), expected, input));
}

for (const [input, why] of [
  ['CA', 'Canada and California are both CA without a country qualifier'],
  ['Seattle, WA', 'WA is Washington and Western Australia'],
  ['Germany', 'a country has no subdivision'],
  ['Zurich, CH', 'a city is not a subdivision'],
  ['', 'empty input'],
]) {
  check(`"${input}" stays unresolved (${why})`, () => equal(iso(input), '', input));
}

console.log('resolveJurisdictionCountryCode');
const country = resolveJurisdictionCountryCode;
for (const [input, expected] of [
  ['Washington, US', 'US'],
  ['Washington, USA', 'US'],
  ['Seattle, WA, USA', 'US'],
  ['Washington', 'US'],
  ['Ontario, CA', 'CA'],
  ['London, UK', 'GB'],
  ['US-WA', 'US'],
  ['DE-BW', 'DE'],
]) {
  check(`country of "${input}" -> ${expected}`, () => equal(country(input), expected, input));
}

for (const [input, why] of [
  ['Seattle, WA', 'WA is a state here, not a country'],
  ['NY', 'a state abbreviation is not a country'],
]) {
  check(`country of "${input}" stays unresolved (${why})`, () => equal(country(input), '', input));
}

if (process.argv.includes('--live')) {
  console.log('live GLEIF format');
  const res = await fetch(
    'https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=Microsoft%20Corporation&page[size]=1',
    { headers: { Accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(20000) }
  );
  const json = await res.json().catch(() => null);
  const record = json?.data?.[0]?.attributes?.entity;
  check('GLEIF publishes a US entity jurisdiction as US-XX', () => {
    if (!record) throw new Error(`no GLEIF record returned (HTTP ${res.status})`);
    if (!/^US-[A-Z]{2}$/.test(String(record.jurisdiction || ''))) {
      throw new Error(`GLEIF jurisdiction was ${JSON.stringify(record.jurisdiction)}`);
    }
    if (record.jurisdiction !== iso('Washington, US')) {
      throw new Error(`GLEIF says ${record.jurisdiction}, our normaliser says ${iso('Washington, US')}`);
    }
  });
}

console.log(`\n${passed}/${passed + failures.length} checks passed`);
if (failures.length) process.exit(1);
