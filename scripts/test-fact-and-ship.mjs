#!/usr/bin/env node
import assert from 'node:assert/strict';
import { parseComparativeClaim, extractElevationMeters, decideComparative, checkComparativeClaim } from '../src/intelligence/comparative-claim.mjs';
import { structuredRates } from '../src/intelligence/final-g-shipping.mjs';

let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};

// --- comparative parsing ---------------------------------------------------
const ev = parseComparativeClaim('Mount Everest is taller than K2.');
ok(ev && ev.subject === 'Mount Everest' && ev.object === 'K2' && ev.dimension === 'elevation', 'parses subject, object and dimension');
ok(ev.negated === false && ev.inverse === false, 'a plain comparative is neither negated nor inverse');

const neg = parseComparativeClaim('Mount Everest is not taller than K2.');
ok(neg && neg.negated === true, 'reads a negated comparative');

const inv = parseComparativeClaim('K2 is shorter than Mount Everest.');
ok(inv && inv.inverse === true && inv.comparative === 'shorter', 'reads an inverse comparative');

ok(parseComparativeClaim('Water boils at 100 degrees Celsius.') === null, 'a non-comparative claim is not parsed');

// --- elevation reading -----------------------------------------------------
ok(extractElevationMeters('Its elevation of 8,848.86 m was established in 2020.') === 8848.86, 'metres with thousands separator');
ok(extractElevationMeters('K2, at 8,611 metres above sea level.') === 8611, 'spelled-out metres');
ok(extractElevationMeters('The summit is 29,031.7 ft above sea level.') === 8848.9, 'feet converted to metres');
ok(extractElevationMeters('A 2 m fence stood nearby.') === null, 'an implausible height is rejected');
ok(extractElevationMeters('No numbers here at all.') === null, 'text without a height yields null');

// --- decision --------------------------------------------------------------
const higher = decideComparative(ev, { name: 'Mount Everest', value: 8848.86 }, { name: 'K2', value: 8611 });
ok(higher.verdict === 'SUPPORTED' && higher.subject_value === 8848.86, 'higher subject supports the claim');
ok(/Mount Everest is higher by 237\.86 m/.test(higher.summary), 'the difference is stated in the summary');

const reversed = decideComparative(parseComparativeClaim('K2 is taller than Mount Everest.'), { name: 'K2', value: 8611 }, { name: 'Mount Everest', value: 8848.86 });
ok(reversed.verdict === 'REFUTED', 'a false comparative is refuted');

const inverse = decideComparative(inv, { name: 'K2', value: 8611 }, { name: 'Mount Everest', value: 8848.86 });
ok(inverse.verdict === 'SUPPORTED', 'a shorter-than claim is scored in its own direction');

const negated = decideComparative(neg, { name: 'Mount Everest', value: 8848.86 }, { name: 'K2', value: 8611 });
ok(negated.verdict === 'REFUTED', 'a negated true comparative is refuted');

ok(decideComparative(ev, { name: 'Mount Everest', value: 8848.86 }, { name: 'K2', value: null }) === null, 'a missing value abstains instead of guessing');

// --- network wrapper, with the response injected ---------------------------
const pages = {
  'Mount%20Everest': { title: 'Mount Everest', extract: "Mount Everest is Earth's highest mountain above sea level. Its elevation of 8,848.86 m (29,031.7 ft) was most recently established in 2020." },
  K2: { title: 'K2', extract: 'K2, at 8,611 metres (28,251 ft) above sea level, is the second-highest mountain on Earth.' }
};
const fakeFetch = async (url) => {
  const key = url.includes('Mount%20Everest') ? 'Mount%20Everest' : 'K2';
  return { ok: true, json: async () => ({ query: { pages: { 1: pages[key] } } }) };
};

const decided = await checkComparativeClaim('Mount Everest is taller than K2.', { fetchImpl: fakeFetch });
ok(decided && decided.verdict === 'SUPPORTED', 'wrapper decides from the two articles');
ok(decided.subject.value_m === 8848.86 && decided.object.value_m === 8611, 'both measured values are reported');
ok(/wikipedia\.org\/wiki/.test(decided.source), 'both sources are cited');

const notComparative = await checkComparativeClaim('Water boils at 100 degrees Celsius.', { fetchImpl: fakeFetch });
ok(notComparative === null, 'wrapper leaves non-comparatives to the generic path');

const noNumbers = await checkComparativeClaim('Mount Everest is taller than K2.', {
  fetchImpl: async () => ({ ok: true, json: async () => ({ query: { pages: { 1: { title: 'X', extract: 'No measurements in this article.' } } } }) })
});
ok(noNumbers === null, 'wrapper abstains when an article has no height');

// --- shipping structured fields -------------------------------------------
const intlOptions = [
  { carrier: 'FedEx', service: 'International Priority', est_low: 240, est_high: 360, est_mid: 300, transit_business_days: '3-5' },
  { carrier: 'FedEx', service: 'International Economy', est_low: 167, est_high: 251, est_mid: 209, transit_business_days: '5-8' },
  { carrier: 'UPS', service: 'Worldwide Expedited', est_low: 163, est_high: 245, est_mid: 204, transit_business_days: '5-8' }
];
const intl = structuredRates(intlOptions, 'USD');
ok(intl.ground_usd === 204 && intl.express_usd === 300, 'cheapest economy and cheapest express are chosen independently');
ok(intl.ground_service === 'UPS Worldwide Expedited' && intl.eta_days === '5-8', 'the chosen service and its transit window are named');

const eur = structuredRates(intlOptions, 'EUR');
ok(eur.ground_usd === null && eur.express_usd === null, 'a non-USD quote is not relabelled as USD');
ok(eur.ground_service === 'UPS Worldwide Expedited', 'the service is still named when the currency is not USD');

const dom = structuredRates([
  { carrier: 'UPS', service: 'Ground', est_usd: 28, transit_business_days: '3-5' },
  { carrier: 'FedEx', service: 'Home Delivery', est_usd: 31, transit_business_days: '3-5' },
  { carrier: 'FedEx', service: 'Priority Overnight', est_usd: 96, transit_business_days: '1' }
], 'USD', { ground: /ground|home/i });
ok(dom.ground_usd === 28 && dom.express_usd === 96, 'domestic ground and overnight rates are read from est_usd');

console.log(`\n${pass}/${pass} fact and ship assertions passed`);
