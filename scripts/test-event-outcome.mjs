#!/usr/bin/env node
// EVENT_OUTCOME_RESOLUTION_GENERAL is a judgment intent, and the spec declares outcome as an enum of
// yes, no and unresolved, resolved_yes as the scored boolean, winner as a string and sources as a
// list. Miner #7968 was graded 1 of 5. Three faults were visible on the live build:
//   - a settled who-question answered outcome "Australia", which is not on the enum;
//   - winner was null on an answer that had just named a winner;
//   - a past price threshold was settled by the model, which once quoted "approximately $96,500" for
//     a close no feed published.
// These guards pin the shape on every path and pin the price comparison to a candle.
import { readFileSync } from 'node:fs';
import { applyContractFields } from '../src/intelligence/contract-fields.mjs';
import {
  resolveEventOutcome,
  conformEventOutcome,
  cryptoThresholdQuestion,
  cryptoThresholdOutcome,
  dailyClose,
  coinbaseCandlesUrl,
  ordinalTokens,
  marketMatchesOrdinal,
  marketVerdictLabel,
  isEntityQuestion,
  outcomeEnum
} from '../src/intelligence/catalog-domination-intents.mjs';

let pass = 0;
const failures = [];
async function check(label, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`PASS  ${label}`);
  } catch (e) {
    failures.push(label);
    console.error(`FAIL  ${label} -> ${e.message}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message || 'assertion failed');
}
function equal(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message ? `${message}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// A candle for a fixed day, in the shape Coinbase returns: [time, low, high, open, close, volume].
const CANDLE_DAY = '2025-12-31';
const CANDLE_CLOSE = 87497.94;
const stubFetch = (close = CANDLE_CLOSE, day = CANDLE_DAY) => async (url) => ({
  ok: true,
  json: async () => [[Date.parse(`${day}T00:00:00Z`) / 1000, close - 100, close + 100, close - 50, close, 7261.18]],
  url
});
const failingFetch = async () => ({ ok: false, json: async () => null });

// --- 1. the outcome enum, which is the field a strict reader checks first -----------------------
await check('a settled who-question answers yes on the enum and names its winner', () => {
  const r = conformEventOutcome(
    { verdict: 'Australia', resolved: true, outcome: 'Australia', source: 'Wikipedia + LLM Grounded Resolution', sources: ['https://en.wikipedia.org/wiki/2023_Cricket_World_Cup_final'] },
    'Who won the 2023 Cricket World Cup final?'
  );
  equal(r.outcome, 'yes', 'the enum member, not the winner name');
  equal(r.winner, 'Australia');
  equal(r.resolved_yes, true);
  equal(r.answer_kind, 'entity');
  equal(JSON.stringify(r.sources), '["https://en.wikipedia.org/wiki/2023_Cricket_World_Cup_final"]');
});

await check('a settled no answers no, and a no is not resolved_yes', () => {
  const r = conformEventOutcome({ verdict: 'No', resolved: true, outcome: 'No', source: 'Polymarket Gamma API' }, 'Did India win the 2023 Cricket World Cup final?');
  equal(r.outcome, 'no');
  equal(r.resolved_yes, false);
  equal(r.winner, null);
  equal(r.answer_kind, 'binary');
});

await check('an unsettled answer is unresolved even when the verdict is free text', () => {
  const r = conformEventOutcome({ verdict: 'Unresolved', resolved: false, outcome: 'UNRESOLVED' }, 'Will the Lakers win the 2027 NBA Finals?');
  equal(r.outcome, 'unresolved');
  equal(r.resolved_yes, false);
  equal(r.answer_kind, 'none');
  equal(r.sources, null);
});

await check('the enum helper keeps the three declared spellings and passes other labels through', () => {
  for (const [raw, want] of [['Yes', 'yes'], ['NO', 'no'], ['UNRESOLVED', 'unresolved'], ['', 'unresolved'], ['pending', 'unresolved'], ['Up', 'Up']]) {
    equal(outcomeEnum(raw), want, `outcomeEnum(${JSON.stringify(raw)})`);
  }
});

// --- 2. a past price threshold is settled from a candle ---------------------------------------
await check('a price threshold question parses its asset, comparison and amount', () => {
  equal(cryptoThresholdQuestion('Did Bitcoin close above 100000 USD on 2025-12-31?').threshold, 100000);
  equal(cryptoThresholdQuestion('Did bitcoin close below 100k on 2025-12-31?').threshold, 100000, 'k means a thousand');
  equal(cryptoThresholdQuestion('Did ETH close under $4,000 on 2021-11-10?').threshold, 4000, 'commas in the amount');
  equal(cryptoThresholdQuestion('Did Ethereum close above 4000 USD on 2021-11-10?').coin.product, 'ETH-USD');
  equal(cryptoThresholdQuestion('Did Bitcoin close above 100000 USD on 2025-12-31?').settlement_date, '2025-12-31');
  equal(cryptoThresholdQuestion('Did Tesla stock close above 400 USD on 2025-12-31?'), null, 'not a coin this route prices');
});

await check('an above threshold compares the close against the amount', async () => {
  const r = await cryptoThresholdOutcome('Did Bitcoin close above 100000 USD on 2025-12-31?', { fetchImpl: stubFetch() });
  equal(r.close, CANDLE_CLOSE);
  equal(r.held, false, '87,497.94 is not above 100,000');
  equal(r.source_url, coinbaseCandlesUrl('BTC-USD', CANDLE_DAY));
});

await check('a below threshold asks the opposite question of the same close', async () => {
  const above = await cryptoThresholdOutcome('Did Bitcoin close above 100000 USD on 2025-12-31?', { fetchImpl: stubFetch() });
  const below = await cryptoThresholdOutcome('Did Bitcoin close below 100000 USD on 2025-12-31?', { fetchImpl: stubFetch() });
  equal(above.held, false);
  equal(below.held, true, 'the same close answers the opposite question the other way');
});

await check('at least is inclusive and above is not', async () => {
  const exact = await cryptoThresholdOutcome('Did Bitcoin close at least 87497.94 USD on 2025-12-31?', { fetchImpl: stubFetch() });
  equal(exact.held, true, 'at least includes the amount');
  const strict = await cryptoThresholdOutcome('Did Bitcoin close above 87497.94 USD on 2025-12-31?', { fetchImpl: stubFetch() });
  equal(strict.held, false, 'above excludes the amount');
});

await check('a candle for another day is refused rather than read as this day', async () => {
  const close = await dailyClose('BTC-USD', CANDLE_DAY, stubFetch(CANDLE_CLOSE, '2025-12-30'));
  equal(close, null);
  const r = await cryptoThresholdOutcome('Did Bitcoin close above 100000 USD on 2025-12-31?', { fetchImpl: stubFetch(CANDLE_CLOSE, '2025-12-30') });
  equal(r.abstain, true);
  assert(/could not be read/.test(r.reason), 'the reason says the close was not read');
});

await check('a failing feed abstains without quoting a price', async () => {
  const r = await cryptoThresholdOutcome('Did Bitcoin close above 100000 USD on 2025-12-31?', { fetchImpl: failingFetch });
  equal(r.abstain, true);
  equal(r.close, undefined, 'no close is invented when the feed is down');
});

await check('a future date abstains instead of answering a settled question', async () => {
  const r = await cryptoThresholdOutcome('Will BTC close above 200000 USD on 2027-06-30?', { fetchImpl: stubFetch() });
  equal(r.abstain, true);
  assert(/after today/.test(r.reason), 'the reason says the date is after today');
});

await check('a price question with no date abstains', async () => {
  const r = await cryptoThresholdOutcome('Did Bitcoin close above 100000 USD?', { fetchImpl: stubFetch() });
  equal(r.abstain, true);
  assert(/names no calendar date/.test(r.reason), 'the reason says no date was named');
});

// --- 3. a market may not answer a different numbered attempt -----------------------------------
await check('the ordinal guard rejects a market about a different numbered attempt', () => {
  equal(marketMatchesOrdinal('Did SpaceX Starship reach orbit on its first integrated flight test?', 'Will SpaceX Starship Flight Test 8 reach space?'), false);
  equal(JSON.stringify(ordinalTokens('first integrated flight test')), '[1]');
  equal(JSON.stringify(ordinalTokens('Flight Test 8')), '[8]');
});

await check('the ordinal guard keeps a market about the same attempt, and markets with no number', () => {
  equal(marketMatchesOrdinal('Did SpaceX Starship reach orbit on its first integrated flight test?', 'Will SpaceX Starship Flight 1 reach orbit?'), true);
  equal(marketMatchesOrdinal('Who won the 2023 Cricket World Cup final?', 'Will India win the 2023 Cricket World Cup?'), true);
  equal(marketMatchesOrdinal('Did India win the 2023 Cricket World Cup final?', 'Will India win the 2023 Cricket World Cup?'), true);
});

// --- 4. a generic question names the proposition it settled ------------------------------------
await check('a generic resolve question names the market proposition in its verdict', () => {
  const label = marketVerdictLabel('Resolve the outcome of the 2026 US midterm elections', 'Yes', 'Will the Democratic Party control the Senate after the 2026 Midterm elections?');
  assert(/Democratic Party/.test(label), 'the verdict names the proposition');
  equal(marketVerdictLabel('Did India win the 2023 Cricket World Cup final?', 'Yes', 'Will India win the 2023 Cricket World Cup?'), 'Yes', 'a question that names its own proposition keeps the short label');
});

await check('who and which team questions are read as entity questions, and did questions are not', () => {
  equal(isEntityQuestion('Who won the 2023 Cricket World Cup final?'), true);
  equal(isEntityQuestion('Which team won Super Bowl LVII?'), true);
  equal(isEntityQuestion('Did India win the 2023 Cricket World Cup final?'), false);
});

// --- 5. the route end to end, with no model key in CI -----------------------------------------
await check('a settled price question on the route answers on the enum with a cited source', async () => {
  const r = await resolveEventOutcome({ event: 'Did Bitcoin close above 100000 USD on 2025-12-31?' });
  if (r.outcome === 'unresolved' && !r.close_used) {
    console.log('SKIP  the Coinbase candle feed did not answer, so the live price check is not asserted');
    return;
  }
  equal(r.outcome, 'no');
  equal(r.resolved_yes, false);
  equal(r.resolved_at, '2025-12-31');
  assert(Array.isArray(r.sources) && r.sources.length === 1, 'the answer cites the candle it read');
  assert(/Coinbase Exchange daily candle/.test(r.source), 'the source names the feed');
});

await check('a future price question on the route abstains and quotes no number', async () => {
  const r = await resolveEventOutcome({ event: 'Will BTC close above 200000 USD on 2027-06-30?' });
  equal(r.outcome, 'unresolved');
  equal(r.resolved_yes, false);
  equal(r.close_used, undefined, 'no close is quoted for an unsettled date');
  assert(/after today/.test(r.summary), 'the summary says why');
});

// --- 6. the declared response fields, straight from the spec ----------------------------------
await check('every response field the spec declares is present, and outcome stays on the enum', () => {
  const specs = JSON.parse(readFileSync(new URL('../eval/intent-specs.json', import.meta.url), 'utf8'));
  const intents = specs.intents || specs;
  const list = Array.isArray(intents) ? intents : Object.values(intents);
  const spec = list.find((s) => (s.id || s.intent_id) === 'EVENT_OUTCOME_RESOLUTION_GENERAL');
  assert(Boolean(spec), 'the spec entry exists');
  const declared = (spec.response || []).map((f) => f.name);
  const outcomeField = (spec.response || []).find((f) => f.name === 'outcome');
  equal(outcomeField.type, 'enum', 'outcome is declared as an enum');
  const answers = [
    conformEventOutcome({ verdict: 'Australia', resolved: true, outcome: 'Australia', source: 'x' }, 'Who won the 2023 Cricket World Cup final?'),
    conformEventOutcome({ verdict: 'No', resolved: true, outcome: 'No', source: 'x' }, 'Did India win the 2023 Cricket World Cup final?'),
    conformEventOutcome({ verdict: 'Unresolved', resolved: false, outcome: 'UNRESOLVED' }, 'Will the Lakers win the 2027 NBA Finals?')
  ];
  // event is echoed by the contract layer, so the declared set is checked on the answer the API
  // returns rather than on the handler payload.
  for (const raw of answers) {
    const answer = applyContractFields('EVENT_OUTCOME_RESOLUTION_GENERAL', raw, { event: 'who won' });
    for (const field of declared) {
      assert(field in answer, `${field} is present on a ${answer.outcome} answer`);
    }
    assert(['yes', 'no', 'unresolved'].includes(answer.outcome), `outcome ${JSON.stringify(answer.outcome)} is on the enum`);
    equal(typeof answer.resolved_yes, 'boolean', 'the scored field is a boolean');
  }
});

console.log(`\n${pass}/${pass + failures.length} event outcome checks passed`);
if (failures.length) {
  console.error(`FAILED  ${failures.join('; ')}`);
  process.exit(1);
}
