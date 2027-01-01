/**
 * Route-level regressions for the two contract param names devnode reports as unmapped on #6314.
 *
 * The devnode warnings read "route has no field for required param(s) game" and "for required
 * param(s) product". The second was already read by the handler, so the only live defect there was
 * the answer shape; the first was a real gap, because GAME_RESULT_GENERAL ignored ?game= entirely and
 * answered "No fixture supplied" to a request that named a fixture.
 *
 * These checks call the handler directly, so they exercise the real extraction and the real answer
 * shape without an HTTP hop. The lookup itself may reach the network; every assertion below holds
 * whether or not the upstream feeds answer, because the point is which param the route reads, not
 * what the feed said today.
 */
import { handleFinalD } from '../src/intelligence/final-d-intents.mjs';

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

const GAME_FIELDS = ['winner', 'home_team', 'away_team', 'home_score', 'away_score', 'date'];
const PRODUCT_FIELDS = ['product', 'verdict', 'authentic', 'evidence'];
const failClosed = (out) => /no fixture supplied/i.test(String(out.summary || ''));

// A GTIN with a correct mod-10 check digit, and the same number with the last digit changed.
const GOOD_GTIN = '5449000000996';
const BAD_GTIN = '5449000000997';

await check('GAME_RESULT_GENERAL reads ?game= instead of answering "no fixture"', async () => {
  const out = await handleFinalD('/api/miner/game-result', { game: 'Who won the Lakers vs Celtics game on 2026-11-29' });
  assert(out && out.intent === 'GAME_RESULT_GENERAL', `intent was ${out && out.intent}`);
  assert(!failClosed(out), `the route ignored ?game= and answered: ${out.summary}`);
  return String(out.verdict).slice(0, 40);
});

await check('?game= and ?query= reach the same lookup', async () => {
  const text = 'Who won the Lakers vs Celtics game on 2026-11-29';
  const viaGame = await handleFinalD('/api/miner/game-result', { game: text });
  const viaQuery = await handleFinalD('/api/miner/game-result', { query: text });
  assert(!failClosed(viaGame) && !failClosed(viaQuery), 'one of the two param names was ignored');
  assert(viaGame.verdict === viaQuery.verdict, `?game= said ${viaGame.verdict}, ?query= said ${viaQuery.verdict}`);
  return viaGame.verdict;
});

await check('the older param names still work', async () => {
  const viaFixture = await handleFinalD('/api/miner/game-result', { fixture: 'Lakers vs Celtics 2026-11-29' });
  const viaTeam = await handleFinalD('/api/miner/game-result', { team: 'Lakers', opponent: 'Celtics' });
  assert(!failClosed(viaFixture), '?fixture= stopped working');
  assert(!failClosed(viaTeam), '?team= and ?opponent= stopped working');
  return 'fixture, team and opponent';
});

await check('an empty request still fails closed and keeps the six fields', async () => {
  const out = await handleFinalD('/api/miner/game-result', {});
  assert(failClosed(out), `an empty request answered: ${out.summary}`);
  for (const k of GAME_FIELDS) assert(k in out, `missing ${k} on the fail-closed answer`);
  return `${GAME_FIELDS.length} fields present, winner ${out.winner}`;
});

await check('PRODUCT_AUTHENTICITY_GENERAL reads ?product= and answers the four contract fields', async () => {
  const out = await handleFinalD('/api/miner/product-authenticity', { product: `Genuine Coca-Cola 500ml barcode ${GOOD_GTIN}` });
  assert(out && out.intent === 'PRODUCT_AUTHENTICITY_GENERAL', `intent was ${out && out.intent}`);
  assert(out.gtin === GOOD_GTIN, `the barcode in ?product= was not read, gtin was ${out.gtin}`);
  for (const k of PRODUCT_FIELDS) assert(k in out, `missing ${k}`);
  assert(typeof out.authentic === 'boolean', `authentic was ${typeof out.authentic}`);
  assert(Array.isArray(out.evidence), `evidence was ${typeof out.evidence}`);
  assert(out.evidence.length >= 1, 'evidence was empty for a resolved barcode');
  return `gtin ${out.gtin}, authentic ${out.authentic}, ${out.evidence.length} evidence rows`;
});

await check('a serial number in ?product= is answered as a serial, not as an empty request', async () => {
  const out = await handleFinalD('/api/miner/product-authenticity', { product: 'Apple AirPods Pro 2 serial H2XQ9K3LMN' });
  assert(!/no product identifier supplied/i.test(String(out.summary || '')), 'the route ignored ?product=');
  assert(out.verdict === 'Cannot confirm serial', `verdict was ${out.verdict}`);
  assert(out.authentic === false, `authentic was ${out.authentic} for a serial with no registry check`);
  return out.verdict;
});

await check('an invalid check digit answers authentic false with the arithmetic in evidence', async () => {
  const out = await handleFinalD('/api/miner/product-authenticity', { gtin: BAD_GTIN });
  assert(out.verdict === 'Invalid GTIN check digit', `verdict was ${out.verdict}`);
  assert(out.authentic === false, `authentic was ${out.authentic}`);
  assert(out.evidence.some((e) => e.check === 'gtin_check_digit'), 'the check digit result is not in evidence');
  return out.verdict;
});

await check('the older identifier param names still work', async () => {
  const viaGtin = await handleFinalD('/api/miner/product-authenticity', { gtin: GOOD_GTIN });
  const viaUpc = await handleFinalD('/api/miner/product-authenticity', { upc: GOOD_GTIN });
  assert(viaGtin.gtin === GOOD_GTIN, `?gtin= gave ${viaGtin.gtin}`);
  assert(viaUpc.gtin === GOOD_GTIN, `?upc= gave ${viaUpc.gtin}`);
  return 'gtin and upc';
});

await check('an empty product request fails closed with the four fields', async () => {
  const out = await handleFinalD('/api/miner/product-authenticity', {});
  assert(/no product identifier supplied/i.test(String(out.summary || '')), `answered: ${out.summary}`);
  for (const k of PRODUCT_FIELDS) assert(k in out, `missing ${k} on the fail-closed answer`);
  assert(out.authentic === false, 'an empty request claimed authenticity');
  return 'four fields present';
});

await check('neither answer carries a dash', async () => {
  const game = await handleFinalD('/api/miner/game-result', {});
  const product = await handleFinalD('/api/miner/product-authenticity', { product: 'Genuine Coca-Cola 500ml barcode 5449000000996' });
  const bad = /[\u2013\u2014]/;
  assert(!bad.test(String(game.summary || '')), 'the game answer carries a dash');
  assert(!bad.test(String(product.summary || '')), 'the product answer carries a dash');
  return 'no em or en dashes';
});

console.log(`\n${passed}/${passed + failed} contract param route checks passed`);
if (failed > 0) process.exit(1);
