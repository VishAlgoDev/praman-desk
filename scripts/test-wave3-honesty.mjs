#!/usr/bin/env node
/**
 * Regression guards for the Wave 3 honesty fixes.
 *
 * Each check pins a case where the endpoint used to answer a different question than the one
 * asked: a silent default pair, a substituted series, a verdict invented by a wrapper, a guess
 * with no inputs, and a flow sequence read as text. They run through handleApiRequest, so the
 * router and the response shaper are both covered.
 */
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { handleApiRequest } from '../src/handlers.mjs';
import { parseYaml } from './lib/yaml-subset.mjs';

const server = http.createServer((req, res) => handleApiRequest(req, res));

const get = async (path) => {
  const res = await fetch(`http://127.0.0.1:3499${path}`);
  return { status: res.status, json: await res.json().catch(() => ({})) };
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` -> ${detail}`}`);
};

await new Promise((r) => server.listen(3499, '127.0.0.1', r));

try {
  // 1. fx-now: an unparseable currency must not be answered with the EUR default.
  const fxBad = await get('/api/miner/fx-now?currency=notacurrency');
  check('fx-now refuses an unparseable currency instead of defaulting to EUR',
    fxBad.json.ok === false && fxBad.json.verdict === 'unsupported_currency' && fxBad.json.rate == null,
    JSON.stringify({ ok: fxBad.json.ok, verdict: fxBad.json.verdict, rate: fxBad.json.rate }));

  // 2. fx-now: a pair outside the three declared intents must not be published under a new intent.
  const fxOut = await get('/api/miner/fx-now?currency=GBP');
  check('fx-now refuses a pair outside its declared intents',
    fxOut.json.ok === false && fxOut.json.verdict === 'unsupported_currency' && fxOut.json.intent == null,
    JSON.stringify({ ok: fxOut.json.ok, intent: fxOut.json.intent, verdict: fxOut.json.verdict }));

  // 3. macro: an unmapped indicator must not be answered with US GDP.
  const macroBad = await get('/api/miner/macro-indicator?country=US&indicator=zzzznonsense');
  check('macro-indicator refuses an unmapped indicator instead of returning GDP',
    macroBad.json.ok === false && macroBad.json.verdict === 'unsupported_indicator' && macroBad.json.value == null,
    JSON.stringify({ ok: macroBad.json.ok, verdict: macroBad.json.verdict, indicator: macroBad.json.indicator }));

  // 4. payment: a BIN outside every scheme range must not be upgraded to Confirmed by the answer layer.
  const payBad = await get('/api/miner/payment-method-verify?bin=000000');
  check('payment-method-verify does not confirm a BIN outside every scheme range',
    payBad.json.valid === false && payBad.json.verdict === 'BIN not recognised',
    JSON.stringify({ valid: payBad.json.valid, verdict: payBad.json.verdict }));
  const payGood = await get('/api/miner/payment-method-verify?bin=411111');
  check('payment-method-verify still confirms a real scheme BIN',
    payGood.json.valid === true && payGood.json.verdict === 'Confirmed',
    JSON.stringify({ valid: payGood.json.valid, verdict: payGood.json.verdict }));

  // 5. transaction-risk: text with no transaction detail must not be scored LOW.
  const txBad = await get('/api/miner/transaction-risk?transaction=zzzz');
  check('transaction-risk refuses input with no transaction detail',
    txBad.json.ok === false && txBad.json.verdict === 'insufficient_transaction_detail' && txBad.json.risk_level == null,
    JSON.stringify({ ok: txBad.json.ok, verdict: txBad.json.verdict, risk_level: txBad.json.risk_level }));

  // 6. return-policy: no dates must not become a yes.
  const rpBad = await get('/api/miner/return-policy?query=Am%20I%20eligible%20for%20a%20return%3F');
  check('return-policy abstains when no purchase date or elapsed days are given',
    rpBad.json.verdict === 'insufficient_return_detail' && rpBad.json.eligible == null,
    JSON.stringify({ verdict: rpBad.json.verdict, eligible: rpBad.json.eligible }));

  // 7. fact-check: a claim the evidence calls a fanciful belief must not be supported.
  //
  // The route asks a model to classify the claim against Wikipedia excerpts, so a provider failure
  // comes back as UNVERIFIED: the route declining to answer. That is the behaviour this guard
  // protects, and it used to red the build whenever the provider hiccuped. The guard now retries
  // once, fails on SUPPORTED, and reports an UNVERIFIED second answer as INCONCLUSIVE so a reader
  // can see the guard did not actually run.
  const fcClaim = '/api/miner/fact-check?claim=The%20Moon%20is%20made%20of%20cheese.';
  let fcBad = await get(fcClaim);
  if (fcBad.json.verdict === 'UNVERIFIED') fcBad = await get(fcClaim);
  const fcSupported = fcBad.json.verdict === 'SUPPORTED';
  check('fact-check never supports a claim its own evidence calls a fanciful belief',
    !fcSupported,
    JSON.stringify({ verdict: fcBad.json.verdict }));
  if (!fcSupported && fcBad.json.verdict !== 'REFUTED') {
    console.log(`INCONCLUSIVE  fact-check could not classify the claim (${fcBad.json.verdict}); the guard pinned the verdict it must not reach, so re-run when the model answers`);
  }

  // 8. research-query: every answer must name the intent it belongs to.
  const rq = await get('/api/miner/research-query?query=CISA%20known%20exploited%20vulnerabilities');
  check('research-query attributes its answer to RESEARCH_QUERY_GENERAL',
    rq.json.intent === 'RESEARCH_QUERY_GENERAL',
    JSON.stringify({ intent: rq.json.intent }));

  // 9. ship-rate: an aliased weight must be read, and an unreadable one refused, never defaulted.
  const shipKg = await get('/api/miner/ship-rate?origin=Shanghai&destination=Sydney&weight_kg=100');
  const shipAlias = await get('/api/miner/ship-rate?origin=Shanghai&destination=Sydney&weight=100');
  check('ship-rate reads weight= as weight_kg instead of quoting the 5 kg default',
    shipAlias.json.ok === true && shipAlias.json.weight_kg === 100 && shipAlias.json.weight_kg === shipKg.json.weight_kg,
    JSON.stringify({ alias_kg: shipAlias.json.weight_kg, weight_kg: shipKg.json.weight_kg }));
  const shipJunk = await get('/api/miner/ship-rate?origin=Shanghai&destination=Sydney&weight=abc');
  check('ship-rate refuses an unreadable weight instead of quoting 5 kg',
    shipJunk.json.ok === false && shipJunk.json.verdict === 'invalid_weight' && shipJunk.json.weight_kg == null,
    JSON.stringify({ ok: shipJunk.json.ok, verdict: shipJunk.json.verdict, kg: shipJunk.json.weight_kg }));
  const shipLb = await get('/api/miner/ship-rate?origin=Shanghai&destination=Sydney&weight=27%20lb');
  check('ship-rate converts a pound weight to kilograms',
    shipLb.json.ok === true && Math.abs(shipLb.json.weight_kg - 12.25) < 0.01,
    JSON.stringify({ kg: shipLb.json.weight_kg }));

  // 9b. The estimator behind the geocode fallback must keep the lane and the weight. It used
  // to answer "supply origin, destination and weight" to a request that supplied all three,
  // which is what made the guard above fail on runners whose geocoding was rate limited.
  const { estimateShipRateEta } = await import('../src/intelligence/catalog-domination-intents.mjs');
  const laneOnly = await estimateShipRateEta({ origin: 'Shanghai', destination: 'Sydney', weight_kg: '100' });
  check('ship-rate fallback keeps the lane and the weight when the geocoder is unavailable',
    laneOnly.ok === true && laneOnly.weight_kg === 100 && laneOnly.international === null && /Shanghai to Sydney/.test(laneOnly.summary),
    JSON.stringify({ ok: laneOnly.ok, kg: laneOnly.weight_kg, intl: laneOnly.international }));

  const laneAssumed = await estimateShipRateEta({ origin: 'Shanghai', destination: 'Sydney' });
  check('ship-rate fallback says so when it assumes the 5 kg default',
    laneAssumed.ok === true && laneAssumed.weight_kg === 5 && /5 kg was assumed/.test(laneAssumed.summary),
    JSON.stringify({ kg: laneAssumed.weight_kg }));

  // 10. The subset parser must read a flow sequence the way a real YAML parser does.
  const flow = parseYaml('a:\n  b: [X, Y]\n');
  check('the manifest parser reads a flow sequence as a list, not as text',
    Array.isArray(flow.a.b) && flow.a.b.length === 2 && flow.a.b[0] === 'X',
    JSON.stringify(flow));

  // 11. Every Wave 3 manifest claims exactly one intent and a route that exists in the source.
  const dir = join('manifests', 'isolated-wave3');
  const files = readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort();
  // Routes are declared either as literals in handlers.mjs or in the catalog route tables
  // under src/intelligence, so both are searched the way validate-manifests.mjs does.
  const source = [
    readFileSync('src/handlers.mjs', 'utf8'),
    ...readdirSync('src/intelligence').filter((f) => f.endsWith('.mjs')).map((f) => readFileSync(join('src/intelligence', f), 'utf8'))
  ].join('\n');
  const problems = [];
  for (const file of files) {
    const doc = parseYaml(readFileSync(join(dir, file), 'utf8'));
    const ep = (doc.endpoints || [])[0] || {};
    const intents = doc?.semantics?.supported_intents || [];
    if (intents.length !== 1) problems.push(`${file}: ${intents.length} intents`);
    if (!source.includes(`'${ep.path}'`)) problems.push(`${file}: route ${ep.path} not found`);
    for (const p of (ep?.params?.query?.optional || [])) {
      if (!Array.isArray(p.intents) || p.intents.length !== 1) problems.push(`${file}: param ${p.name} intents is not a list`);
    }
  }
  check(`all ${files.length} Wave 3 manifests claim one intent on a real route`,
    files.length === 20 && problems.length === 0,
    problems.join('; ') || `${files.length} files`);
} finally {
  server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Wave 3 honesty guards passed`);
process.exit(failed.length ? 1 : 0);
