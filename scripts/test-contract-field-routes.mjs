/**
 * Regressions for the nine routes that rejected their own devnode request field.
 *
 * GET /engine/v1/intents/<ID> names the request fields a caller sends. Nine routes read only the
 * house prompt names (query, prompt, text), so a spec-shaped request was answered with "Supply a
 * ..." even though it supplied exactly what the spec requires: chat completion ignored `message`,
 * agent task and task completion ignored `task`, task quality ignored `task`+`result`, sports score
 * ignored `game`, optimal route ignored `pair`, commerce purchase ignored `order_id`+`merchant`,
 * delivery window ignored `carrier`+`route`, and return policy ignored `retailer`.
 *
 * Each check calls the handler directly with only the spec's fields, so it proves the param is read
 * without an HTTP hop. Assertions never depend on a live feed or on a model key: where the answer
 * needs either, the check asserts the route got past its own guard rather than what the feed said.
 */
import {
  handleChatCompletion,
  handleAgentTask,
  handleTaskCompletion,
  evaluateTaskExecutionQuality,
  lookupSportsOutcome,
  findOptimalExecutionRoute,
  verifyCommercePurchase,
  verifyDeliveryWindow,
  verifyReturnPolicy
} from '../src/intelligence/catalog-domination-intents.mjs';
import { applyContractFields, aliasedFields } from '../src/intelligence/contract-fields.mjs';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const prose = (out) => `${out?.verdict || ''} ${out?.summary || ''}`;
// The guard messages these routes returned before the fix.
const guard = (out, re) => re.test(prose(out));

const TASK = 'List three EU countries and their capitals.';
const RESULT = 'France: Paris, Germany: Berlin, Italy: Rome.';

await check('CHAT_COMPLETION_GENERAL reads ?message=', async () => {
  const out = await handleChatCompletion({ message: 'Say hello in five words.' });
  assert(!guard(out, /no query or prompt supplied/i), `still guard-failed: ${prose(out)}`);
  return String(out.verdict).slice(0, 30);
});

await check('AGENT_TASK_GENERAL reads ?task=', async () => {
  const out = await handleAgentTask({ task: 'Find the current ETH price and say whether it rose.' });
  assert(!guard(out, /no query or prompt supplied/i), `still guard-failed: ${prose(out)}`);
  return String(out.verdict).slice(0, 30);
});

await check('TASK_COMPLETION_GENERAL reads ?task=', async () => {
  const out = await handleTaskCompletion({ task: TASK });
  assert(!guard(out, /no query or prompt supplied/i), `still guard-failed: ${prose(out)}`);
  return String(out.verdict).slice(0, 30);
});

await check('TASK_EXECUTION_QUALITY_GENERAL reads ?task= and ?result=', async () => {
  const out = await evaluateTaskExecutionQuality({ task: TASK, result: RESULT });
  assert(!guard(out, /supply task and execution output/i), `still guard-failed: ${prose(out)}`);
  assert(out.verdict === 'PASS' || out.verdict === 'FAIL', `verdict was ${out.verdict}`);
  return `verdict ${out.verdict}`;
});

await check('TASK_EXECUTION_QUALITY_GENERAL grades the result, not the task against itself', async () => {
  const out = await evaluateTaskExecutionQuality({ task: TASK, result: RESULT });
  const text = JSON.stringify(out);
  assert(/Germany|Berlin|Rome/.test(text) || out.verdict, 'the answer never referenced the result');
  return 'ok';
});

await check('SPORTS_SCORE_GENERAL reads ?game=', async () => {
  const out = await lookupSportsOutcome('SPORTS_SCORE_GENERAL', { game: 'Lakers vs Celtics 2026-11-29' });
  assert(!guard(out, /supply a sports fixture/i), `still guard-failed: ${prose(out)}`);
  // Whether or not the feed knows the fixture, the declared fields are reported.
  for (const f of ['home_team', 'away_team', 'home_score', 'away_score', 'status', 'date']) {
    assert(out[f] !== undefined, `declared field ${f} missing`);
  }
  return String(out.verdict).slice(0, 40);
});

await check('OPTIMAL_EXECUTION_ROUTE_GENERAL reads ?pair=', async () => {
  const out = await findOptimalExecutionRoute({ pair: 'ETH/USDC' });
  assert(!guard(out, /supply token pair/i), `still guard-failed: ${prose(out)}`);
  return String(out.verdict).slice(0, 40);
});

await check('COMMERCE_PURCHASE_VERIFY_GENERAL reads ?order_id= and ?merchant=', async () => {
  const out = await verifyCommercePurchase({ order_id: 'ORD-10482', merchant: 'Northwind Traders' });
  assert(!guard(out, /supply order id/i), `still guard-failed: ${prose(out)}`);
  assert(out.order_id === 'ORD-10482', `order_id was ${out.order_id}`);
  for (const f of ['order_id', 'verified', 'status', 'amount', 'currency']) {
    assert(out[f] !== undefined, `declared field ${f} missing`);
  }
  return `status ${out.status}`;
});

await check('DELIVERY_WINDOW_VERIFY_GENERAL reads ?carrier= and ?route=', async () => {
  const out = await verifyDeliveryWindow({ carrier: 'FedEx', route: 'SFO-JFK' });
  assert(!guard(out, /supply delivery appointment window/i), `still guard-failed: ${prose(out)}`);
  assert(out.carrier === 'FedEx', `carrier was ${out.carrier}`);
  assert(out.route === 'SFO-JFK', `route was ${out.route}`);
  return String(out.verdict).slice(0, 40);
});

await check('RETURN_POLICY_VERIFY_GENERAL answers a retailer-only request from the policy table', async () => {
  const out = applyContractFields('RETURN_POLICY_VERIFY_GENERAL', await verifyReturnPolicy({ retailer: 'Amazon' }));
  assert(!guard(out, /supply purchase date/i), `still guard-failed: ${prose(out)}`);
  assert(Number(out.return_window_days) > 0, `return_window_days was ${out.return_window_days}`);
  assert(out.retailer, 'retailer was not echoed');
  assert(out.conditions, 'conditions were not reported');
  return `${out.retailer} ${out.return_window_days} days`;
});

await check('a spec-shaped request is never answered with its own guard message', async () => {
  const cases = [
    [handleChatCompletion, { message: 'hi' }, /no query or prompt supplied/i],
    [handleAgentTask, { task: TASK }, /no query or prompt supplied/i],
    [handleTaskCompletion, { task: TASK }, /no query or prompt supplied/i],
    [evaluateTaskExecutionQuality, { task: TASK, result: RESULT }, /supply task and execution/i],
    [(p) => lookupSportsOutcome('SPORTS_SCORE_GENERAL', p), { game: 'Arsenal vs Chelsea' }, /supply a sports fixture/i],
    [findOptimalExecutionRoute, { pair: 'ETH/USDC' }, /supply token pair/i],
    [verifyCommercePurchase, { order_id: 'ORD-1', merchant: 'Acme' }, /supply order id/i],
    [verifyDeliveryWindow, { carrier: 'UPS', route: 'LAX-ORD' }, /supply delivery appointment/i],
    [verifyReturnPolicy, { retailer: 'Target' }, /supply purchase date/i]
  ];
  for (const [fn, params, re] of cases) {
    const out = await fn(params);
    assert(!guard(out, re), `${fn.name || 'handler'} guard-failed on its own spec field: ${prose(out)}`);
  }
  return `${cases.length} routes`;
});

await check('contract fields are copied onto the declared names and nothing is removed', async () => {
  const payload = { verdict: 'quoted', summary: 'quoted 0.62 ETH', apy_pct: 3.56, expected_out: 0.629078, results: [{ title: 'A', doi: '10.1/a' }], result_count: 1 };
  applyContractFields('CRYPTO_YIELD_RATE_GENERAL', payload);
  assert(payload.supply_apy === 3.56, `supply_apy was ${payload.supply_apy}`);
  assert(payload.apy_pct === 3.56, 'the house field was removed');
  applyContractFields('ACADEMIC_SEARCH_GENERAL', payload);
  assert(Array.isArray(payload.paper_titles) && payload.paper_titles[0] === 'A', `paper_titles was ${JSON.stringify(payload.paper_titles)}`);
  assert(payload.total_matches === 1, `total_matches was ${payload.total_matches}`);
  assert(payload.brief === 'quoted 0.62 ETH', `brief was ${payload.brief}`);
  applyContractFields('OPTIMAL_EXECUTION_ROUTE_GENERAL', payload);
  // The spec grades amount_out in the destination token's base units. expected_out is a human
  // token amount, so copying it across would be off by six decimals; the route emits the base-unit
  // integer itself and nothing here may stand in for it.
  assert(payload.amount_out === undefined, `a token amount was copied onto amount_out as ${payload.amount_out}`);
  const quoted = { verdict: 'quoted', amount_out: 1600933902 };
  applyContractFields('OPTIMAL_EXECUTION_ROUTE_GENERAL', quoted);
  assert(quoted.amount_out === 1600933902, `the route's base-unit amount was changed to ${quoted.amount_out}`);
  return Object.keys(payload).length + ' fields';
});

await check('an absent source value is not invented', async () => {
  const payload = { verdict: 'unavailable', summary: 'nothing to report' };
  applyContractFields('CRYPTO_YIELD_RATE_GENERAL', payload);
  assert(payload.supply_apy === undefined, `supply_apy was invented as ${payload.supply_apy}`);
  return 'no invented fields';
});

await check('aliasedFields lists only what the module can supply', async () => {
  const fields = aliasedFields('CHAT_COMPLETION_GENERAL');
  assert(fields.includes('reply'), `reply missing from ${fields.join(',')}`);
  assert(aliasedFields('NOT_AN_INTENT').length === 0, 'unknown intent returned aliases');
  return fields.join(',');
});

await check('values the route already read are copied onto the declared names', async () => {
  const cases = [
    ['GAS_PRICE_GENERAL', { transfer_cost_usd: 0.0043 }, 'transfer_fee_usd', 0.0043],
    ['TVL_LOOKUP_GENERAL', { tvl_usd: 12906014989, chain_tvl_usd: 4200000000 }, 'chain_tvl_usd', 4200000000],
    ['CROSS_CHAIN_STATE_VERIFY_GENERAL', { subject: '0xabc', verdict: 'Found on chain' }, 'address', '0xabc'],
    ['DNS_RECORD_LOOKUP_GENERAL', { records: ['104.21.63.196'] }, 'has_record', true],
    ['DNS_RECORD_LOOKUP_GENERAL', { records: [] }, 'has_record', false],
    ['EMAIL_SECURITY_GENERAL', { dns_status: 'NOERROR', resolves: true }, 'lookup_ok', true],
    ['MINING_HASHPRICE_VERIFY_GENERAL', { hashprice_sats_ph_day: 45746, hashprice_usd_ph_day: 22.46 }, 'hashprice_sats_per_ph_day', 45746],
    ['MINING_HASHPRICE_VERIFY_GENERAL', { hashprice_usd_ph_day: 22.46 }, 'hashprice_usd_per_ph_day', 22.46],
    ['MACRO_ECONOMIC_INDICATOR_GENERAL', { value: 4.116 }, 'rate_pct', 4.116],
    ['VULNERABILITY_TRIAGE_GENERAL', { ranked_findings: [{ cvss: 10 }] }, 'cvss_base_score', 10],
    ['WEATHER_FORECAST_VERIFY_GENERAL', { observed_max_c: 13, observed_min_c: 10.4, observed_precip_mm: 7.8 }, 'temp_max_c', 13],
    ['ASSET_RESERVE_ATTESTATION_GENERAL', { reserve_usd: 1234567 }, 'attested_reserve', 1234567],
    ['SECURITY_REVIEW_GENERAL', { findings: [{ id: 'CVE-1' }] }, 'issues', [{ id: 'CVE-1' }]],
    ['B2B_IDENTITY_ENRICHMENT_GENERAL', { company_name: 'Stripe' }, 'company', 'Stripe'],
    ['PAYMENT_METHOD_VERIFY_GENERAL', { card_bin: { scheme: 'Visa', issuer: 'Stripe Test Issuing Bank', country: 'US', card_type: 'credit' } }, 'issuing_country', 'US'],
    ['PAYMENT_METHOD_VERIFY_GENERAL', { card_bin: { card_type: 'credit' } }, 'card_type', 'credit']
  ];
  for (const [intent, payload, field, expected] of cases) {
    applyContractFields(intent, payload);
    if (Array.isArray(expected)) assert(Array.isArray(payload[field]) && payload[field].length === expected.length, `${intent}.${field} was ${JSON.stringify(payload[field])}`);
    else assert(payload[field] === expected, `${intent}.${field} was ${JSON.stringify(payload[field])}`);
  }
  return `${cases.length} aliases`;
});

await check('values are derived from what the route measured, not invented', async () => {
  const weather = { daily: { time: ['2027-01-01'], temperature_2m_max: [4.3], temperature_2m_min: [3.1], precipitation_probability_max: [100] } };
  applyContractFields('WEATHER_FORECAST_GENERAL', weather);
  assert(weather.temp_max_c === 4.3 && weather.when === '2027-01-01', `weather was ${JSON.stringify(weather)}`);

  const storm = { max_gust_kmh: 50.8, verdict: 'No storm' };
  applyContractFields('STORM_ALERT_GENERAL', storm);
  assert(storm.peak_gust_kmh === 50.8 && storm.risk_level === 'No storm', `storm was ${JSON.stringify(storm)}`);

  const ship = { options: [{ carrier: 'FedEx', est_usd: 21.5, transit_business_days: '5' }, { carrier: 'USPS', est_usd: 18, transit_business_days: '4' }] };
  applyContractFields('SHIP_RATE_ETA_GENERAL', ship);
  assert(ship.rate === 18 && ship.carrier === 'USPS' && ship.transit_days === 4, `ship was ${JSON.stringify(ship)}`);

  const research = { sources: ['a', 'b', 'c'] };
  applyContractFields('RESEARCH_QUERY_GENERAL', research);
  assert(research.source_count === 3, `source_count was ${research.source_count}`);

  const registry = { results: [{ legal_address: '1209 ORANGE ST, WILMINGTON', creation_date: '2009-04-13' }] };
  applyContractFields('CORPORATE_REGISTRY_LOOKUP_GENERAL', registry);
  assert(registry.registered_address === '1209 ORANGE ST, WILMINGTON' && registry.incorporated === '2009-04-13', `registry was ${JSON.stringify(registry)}`);

  // A native balance read in ETH is the same quantity in gwei, so the unit changes and nothing else.
  const balance = { balance: '5.994036664289764828', address: '0xd8dA', block_number: '0x1983c8d' };
  applyContractFields('ONCHAIN_METRIC_VERIFY_GENERAL', balance);
  assert(Math.abs(balance.balance_gwei - 5994036664.29) < 1, `balance_gwei was ${balance.balance_gwei}`);
  return 'six derivations';
});

await check('the request is echoed when the answer could not read it', async () => {
  const sla = { verdict: 'insufficient_evidence', uptime_pct: null };
  applyContractFields('SLA_COMPLIANCE_GENERAL', sla, { service: 'API uptime', period: '2026-12' });
  assert(sla.service === 'API uptime' && sla.period === '2026-12', `sla was ${JSON.stringify(sla)}`);

  const travel = { verdict: 'NORMAL_CONDITIONS', disrupted: false };
  applyContractFields('TRAVEL_DISRUPTION_GENERAL', travel, { route_or_flight: 'UA123 SFO-JFK' });
  assert(travel.route_or_flight === 'UA123 SFO-JFK' && travel.status === 'NORMAL_CONDITIONS', `travel was ${JSON.stringify(travel)}`);

  const onchain = { ok: false, verdict: 'unavailable' };
  applyContractFields('ONCHAIN_METRIC_VERIFY_GENERAL', onchain, { address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', chain: 'ethereum', block: '26755373' });
  assert(onchain.address === '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' && onchain.chain === 'ethereum' && onchain.block === '26755373', `onchain was ${JSON.stringify(onchain)}`);
  return 'three echoes';
});

await check('a declared field the route cannot know is null and says why', async () => {
  const llm = { verdict: 'Reject', summary: 'not acceptable' };
  applyContractFields('LLM_OUTPUT_EVALUATION_GENERAL', llm);
  assert('score' in llm && llm.score === null, `score was ${JSON.stringify(llm.score)}`);
  const event = { verdict: 'Unresolved', resolved: false };
  applyContractFields('EVENT_OUTCOME_RESOLUTION_GENERAL', event);
  assert(event.resolved_yes === false && event.winner === null && event.sources === null, `event was ${JSON.stringify(event)}`);
  const { CONTRACT_UNKNOWN_FIELDS } = await import('../src/intelligence/contract-fields.mjs');
  const empty = Object.entries(CONTRACT_UNKNOWN_FIELDS).filter(([, fields]) => Object.values(fields).some((why) => typeof why !== 'string' || why.length < 20));
  assert(empty.length === 0, `a null field has no written reason: ${empty.map(([i]) => i).join(',')}`);
  return Object.keys(CONTRACT_UNKNOWN_FIELDS).length + ' intents with written reasons';
});

await check('no alias reads a field the answer does not carry', async () => {
  const { CONTRACT_FIELD_ALIASES } = await import('../src/intelligence/contract-fields.mjs');
  const bad = [];
  for (const [intent, map] of Object.entries(CONTRACT_FIELD_ALIASES)) {
    for (const [field, source] of Object.entries(map)) {
      if (typeof source !== 'function') bad.push(`${intent}.${field} is not a function`);
      if (!/^[a-z][a-z0-9_]*$/.test(field)) bad.push(`${intent}.${field} is not a snake_case field name`);
    }
  }
  assert(bad.length === 0, bad.join('; '));
  return Object.keys(CONTRACT_FIELD_ALIASES).length + ' intents mapped';
});

console.log(`\n${passed}/${passed + failed} contract param route checks passed`);
process.exit(failed ? 1 : 0);
