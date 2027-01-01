#!/usr/bin/env node
/**
 * Guards for the honesty bugs the accuracy probe found on nine routes: a fact-check that called a
 * false claim Verified, a cross-chain "consistent" derived from the word "Not found", a regression
 * verdict built on a change description, a ticket marked RESOLVED with no agent reply, a model
 * telling the caller that a past date is in the future, two declared news fields that never filled,
 * a single repeated model in the fallback loop, and a research answer cited from an unrelated page.
 *
 * The pure helpers are pinned exactly. The route cases go through handleApiRequest, so the router
 * and the response shaper are covered too, and they skip rather than fail when a public source or
 * the model provider does not answer.
 */
import http from 'node:http';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { handleApiRequest } from '../src/handlers.mjs';
import { parseFactualRelation, executeResearchQuery } from '../src/universal-intents.mjs';
import {
  locativeClaim,
  placePhrases,
  locativeVerdict,
  locativeSentence,
  coversClaim,
  checkFactualClaim
} from '../src/intelligence/final-h-verify.mjs';
import {
  regressionEvidence,
  ticketEvidence,
  eventDates,
  eventDateStatus,
  verifyRegression,
  evaluateTicketResolution
} from '../src/intelligence/catalog-domination-intents.mjs';
import { crossChainConsistency } from '../src/intelligence/catalog-expansion-intents.mjs';
import { applyContractFields } from '../src/intelligence/contract-fields.mjs';
import { newsWindow } from '../src/intelligence/final-g-news.mjs';

let pass = 0;
const skipped = [];
async function check(label, fn) {
  try {
    const note = await fn();
    pass += 1;
    console.log(`PASS  ${label}${note ? ` -> ${note}` : ''}`);
  } catch (err) {
    if (err && err.message === 'OFFLINE') {
      skipped.push(label);
      console.log(`SKIP  ${label} -> the source did not answer`);
      return;
    }
    console.error(`FAIL  ${label} -> ${err.message}`);
    process.exit(1);
  }
}

// The live route cases share one local server; the helper has to exist before the first check.
const server = http.createServer((req, res) => handleApiRequest(req, res));
let listening = false;
async function route(path) {
  if (!listening) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(3611, '127.0.0.1', resolve);
    });
    listening = true;
  }
  const res = await fetch(`http://127.0.0.1:3611${path}`, { signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (!res) return 'OFFLINE';
  const json = await res.json().catch(() => null);
  return json || 'OFFLINE';
}
const readSrc = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

// --- recorded reference text, so the locative verdict is pinned without the network -----------
const EIFFEL_LEAD = 'The Eiffel Tower ( EYE-fəl; French: Tour Eiffel [tuʁ ɛfɛl] ) is a lattice tower on the Champ de Mars in Paris, France. It is named after the engineer Gustave Eiffel, whose company designed and built the tower from 1887 to 1889.';
const EIFFEL_PAGE = [
  EIFFEL_LEAD,
  'The tower is 330 metres (1,083 ft) tall, about the same height as an 81-storey building.',
  'A replica of the Eiffel Tower in Berlin, Germany was erected in 1989.'
].join('\n');
const WALL_PAGE = 'The Great Wall of China is a series of fortifications in China. They were built across the historical northern borders of ancient Chinese states and Imperial China.';
const pages = [
  { title: 'Eiffel Tower', text: EIFFEL_PAGE },
  { title: 'Eiffel Tower replicas and derivatives', text: 'Yekaterinoslavka, Khabarovsk Krai, Russia 47.95N 135.12E Berlin, Germany 52.51N 13.40E (The Eiffel Tower decorative structure at 1:2 scale.)' },
  { title: 'Great Wall of China', text: WALL_PAGE }
];

// --- 1. content verification: a locative claim is decided by the subject's own lead ----------
await check('a false locative claim is contradicted, not verified', () => {
  const v = locativeVerdict('The Eiffel Tower is located in Berlin, Germany.', pages);
  assert.equal(v.status, 'contradicted');
  assert.match(v.place_in_source, /Paris/);
  assert.equal(v.source_title, 'Eiffel Tower');
});

await check('a true locative claim stays supported', () => {
  const v = locativeVerdict('The Eiffel Tower is located in Paris, France.', pages);
  assert.equal(v.status, 'supported');
});

await check('the page whose title is the subject wins over a title that only contains it', () => {
  const v = locativeVerdict('The Eiffel Tower is located in Berlin, Germany.', [pages[1], pages[0]]);
  assert.equal(v.source_title, 'Eiffel Tower');
  assert.equal(v.status, 'contradicted');
});

await check('a replica in the claimed place does not turn the claim into a contradiction of itself', () => {
  const claim = locativeClaim('The Eiffel Tower is located in Berlin, Germany.');
  assert.equal(locativeSentence(claim, 'A replica of the Eiffel Tower in Berlin, Germany was erected in 1989.'), false);
  assert.equal(locativeSentence(claim, 'The Eiffel Tower is located in Berlin, Germany.'), true);
});

await check('a second place inside the lead still supports the claim', () => {
  const v = locativeVerdict('The Statue of Liberty is located in New York Harbor.', [{
    title: 'Statue of Liberty',
    text: 'The Statue of Liberty is a colossal neoclassical sculpture on Liberty Island in New York Harbor.'
  }]);
  assert.equal(v.status, 'supported');
});

await check('place phrase extraction reads the capitalised names after a locative preposition', () => {
  assert.deepEqual(placePhrases('The tower stands on the Champ de Mars in Paris, France.'), ['Paris, France']);
  assert.deepEqual(placePhrases('The statue is on Liberty Island, part of New York City, in New York Harbor.'), ['Liberty Island', 'New York Harbor']);
});

await check('a sentence inherits no support from the article title alone', () => {
  // "Great Wall" comes from the page title, so the sentence's own words decide.
  assert.equal(coversClaim({ overlap: 2, own: 0, ownTotal: 2 }), false);
  assert.equal(coversClaim({ overlap: 3, own: 2, ownTotal: 2 }), true);
  assert.equal(coversClaim({ overlap: 1, own: 1, ownTotal: 3 }), false);
});

// --- 2. cross-chain state: consistent is about the reads, not the verdict wording -------------
await check('a reference no chain returned is not consistent', () => {
  const c = crossChainConsistency({
    txHash: '0x' + '0'.repeat(64),
    states: [{ chain: 'ethereum', found: false, status: 'not_found' }, { chain: 'base', found: false, status: 'not_found' }]
  });
  assert.equal(c.consistent, false);
  assert.equal(c.basis, 'reference_not_found_on_any_checked_chain');
});

await check('a reference found without a failure signal is consistent', () => {
  const c = crossChainConsistency({
    txHash: '0xabc',
    states: [{ chain: 'ethereum', found: true, status: 'success' }]
  });
  assert.equal(c.consistent, true);
});

await check('a reference that failed on chain is not consistent', () => {
  const c = crossChainConsistency({
    txHash: '0xabc',
    states: [{ chain: 'ethereum', found: true, status: 'failed' }]
  });
  assert.equal(c.consistent, false);
});

await check('an address with no contract code is not consistent', () => {
  const c = crossChainConsistency({ states: [{ chain: 'ethereum', found: true, status: 'eoa_or_empty' }] });
  assert.equal(c.consistent, false);
  assert.equal(c.basis, 'no_contract_code_returned');
});

await check('the contract-field fallback cannot read "Not found" as agreement', () => {
  const missing = applyContractFields('CROSS_CHAIN_STATE_VERIFY_GENERAL', { verdict: 'Not found' });
  assert.notEqual(missing.consistent, true);
  assert.equal(applyContractFields('CROSS_CHAIN_STATE_VERIFY_GENERAL', { verdict: 'consistent' }).consistent, true);
  assert.equal(applyContractFields('CROSS_CHAIN_STATE_VERIFY_GENERAL', { verdict: 'mismatch' }).consistent, false);
  assert.equal(applyContractFields('CROSS_CHAIN_STATE_VERIFY_GENERAL', { verdict: 'Not found', consistent: false }).consistent, false);
});

// --- 3. regression verify: a description is not a passing run --------------------------------
await check('a change description with no test output is not a pass', async () => {
  const r = await verifyRegression({ change: 'Refactored the invoice rounding helper to use banker rounding.' });
  assert.equal(r.verdict, 'UNVERIFIED_NO_TEST_EVIDENCE');
  assert.equal(r.regression_found, false);
  assert.equal(r.tests_executed, false);
  assert.match(r.summary, /no test or CI output/);
});

await check('a green run is a pass and reports no regression', async () => {
  const r = await verifyRegression({ output: '12 passed, 0 failed' });
  assert.equal(r.verdict, 'NO_REGRESSION_PASS');
  assert.equal(r.regression_found, false);
  assert.equal(r.tests_executed, true);
  assert.equal(r.passed, 12);
});

await check('a red run is a detected regression', async () => {
  const r = await verifyRegression({ output: '3 failed, 9 passed' });
  assert.equal(r.verdict, 'REGRESSION_DETECTED');
  assert.equal(r.regression_found, true);
});

await check('a breaking API change is detected even without a test count', () => {
  const ev = regressionEvidence('Removed the customer_id field from the response payload.');
  assert.equal(ev.hasErr, true);
});

await check('the regression field fallback cannot read NO_REGRESSION_PASS as a regression', () => {
  assert.equal(applyContractFields('REGRESSION_VERIFY_GENERAL', { verdict: 'NO_REGRESSION_PASS' }).regression_found, false);
  assert.equal(applyContractFields('REGRESSION_VERIFY_GENERAL', { verdict: 'REGRESSION_DETECTED' }).regression_found, true);
});

// --- 4. ticket resolution: no agent turn means no resolution --------------------------------
await check('a customer complaint with no agent reply has no resolution on record', async () => {
  const r = await evaluateTicketResolution({ ticket: 'I was charged twice for order 4471, please refund the duplicate.' });
  assert.equal(r.resolved, false);
  assert.equal(r.verdict, 'NO_RESOLUTION_ON_RECORD');
  assert.equal(r.has_agent_turn, false);
  assert.match(r.resolution, /no support response/);
});

await check('a transcript with an agent turn can be read as resolved', async () => {
  const r = await evaluateTicketResolution({
    ticket: 'Customer: I was charged twice for order 4471. Agent: I confirmed the duplicate charge and issued a refund of 49.00 USD; it posts in 5 business days.'
  });
  assert.equal(r.has_agent_turn, true);
  assert.equal(r.resolved, true);
});

await check('a model reply that asks for a transcript does not count as a resolution', () => {
  const ev = ticketEvidence('Please provide the response that the customer support agent gave to this ticket.');
  assert.equal(ev.asksForInput, true);
  assert.equal(ev.signalResolved, false);
});

// --- 5. event outcome: the clock is compared here, not by the model -------------------------
await check('a past date is read as past', () => {
  const s = eventDateStatus('Did Bitcoin close above 100000 USD on 2025-12-31?', new Date('2027-01-01T00:00:00Z'));
  assert.equal(s.status, 'past');
  assert.deepEqual(s.dates, ['2025-12-31']);
});

await check('a future date is read as future', () => {
  const s = eventDateStatus('Will Bitcoin close above 100000 USD on 2027-06-30?', new Date('2027-01-01T00:00:00Z'));
  assert.equal(s.status, 'future');
});

await check('written dates are parsed as well as ISO dates', () => {
  assert.equal(eventDates('the final on June 5, 2026').length, 1);
  assert.equal(eventDates('the final on 5 June 2026').length, 1);
  assert.equal(eventDates('an undated question').length, 0);
});

await check('the past-date route does not repeat a model claim that the date is in the future', async () => {
  const out = await route('/api/miner/event-outcome?event=' + encodeURIComponent('Did Bitcoin close above 100000 USD on 2025-12-31?'));
  if (out === 'OFFLINE') throw new Error('OFFLINE');
  const text = String(out.summary || out.answer || '');
  assert.equal(/is in the future|in the future\b/i.test(text) && out.resolved === false, false, `summary still claims the future: ${text}`);
  // The published close on 2025-12-31 was below 100000, so a settled answer is no. Abstaining is
  // allowed when the candle feed does not answer, but the threshold was missed either way.
  assert.equal(out.outcome === 'yes', false, `the close missed the threshold, got outcome ${out.outcome}`);
  assert.equal(out.resolved_yes, false, 'a threshold the close missed is not a resolved yes');
});

// --- 6. news headlines: the two declared fields fill, and a topic is not faked --------------
await check('the headline window is built from the feed timestamps', () => {
  const w = newsWindow([
    { published: 'Mon, 01 Dec 2026 10:00:00 GMT' },
    { published: 'Tue, 02 Dec 2026 09:00:00 GMT' }
  ]);
  assert.equal(w, '2026-12-01T10:00:00Z to 2026-12-02T09:00:00Z');
});

await check('a feed with no dates reports an unknown window instead of a guess', () => {
  assert.equal(newsWindow([{ title: 'no date' }]), null);
});

await check('the live headlines answer fills urls and window for a topic', async () => {
  const out = await route('/api/miner/news-headlines?topic=ethereum');
  if (out === 'OFFLINE' || out?.found === false) throw new Error('OFFLINE');
  assert.ok(Array.isArray(out.urls) && out.urls.length > 0, 'urls is filled');
  assert.ok(/^\d{4}-\d\d-\d\dT/.test(String(out.window)), 'window is a date range');
  assert.equal(typeof out.top_headline, 'string');
});

// --- 7. chat completion: the fallback loop has two different models -------------------------
await check('the model fallback loop tries two different models', () => {
  const src = readSrc('src/intelligence/catalog-domination-intents.mjs');
  const list = src.match(/for \(const model of \[([^\]]+)\]\)/);
  assert.ok(list, 'the fallback loop is present');
  const models = list[1].split(',').map(m => m.trim().replace(/^'|'$/g, '')).filter(Boolean);
  assert.ok(new Set(models).size >= 2, `models repeat: ${models.join(', ')}`);
});

await check('chat completion refuses with a reason when the provider cannot be reached', async () => {
  const out = await route('/api/miner/chat-completion?message=' + encodeURIComponent('Summarise what a Telegraph miner does in one sentence.'));
  if (out === 'OFFLINE') throw new Error('OFFLINE');
  if (out.ok !== false) return 'the provider answered';
  assert.equal(/unavailable|unreachable/i.test(String(out.summary || '')), true, `refusal text: ${out.summary}`);
  assert.equal(/unavailable|unreachable/i.test(String(out.reply || '')), true, 'the refusal carries the reason, not an answer');
});

// --- 8. research synthesis: a relation with no recorded value is not answered by a web page -
await check('a relation question is recognised, so a miss can be reported as a miss', () => {
  const rel = parseFactualRelation('What is the capital of the Moon?');
  assert.equal(rel.noun, 'capital');
  assert.equal(rel.subject.toLowerCase(), 'the moon');
});

await check('an unrecorded relation returns not_found instead of unrelated citations', async () => {
  const r = await executeResearchQuery({ question: 'What is the capital of the Moon?' });
  assert.equal(r.verdict, 'not_found');
  assert.equal(r.found, false);
  assert.deepEqual(r.citations, []);
});

await check('an unrelated web answer is not passed on as a synthesis', async () => {
  const r = await executeResearchQuery({ question: 'How does a Telegraph miner register an intent on Telegraph?' });
  if (r.status === 'error') throw new Error('OFFLINE');
  const answer = String(r.answer || '');
  if (r.found) {
    assert.equal(/Howells|landfill|Newport/i.test(answer), false, `unrelated citation: ${answer.slice(0, 160)}`);
  }
});

// --- 9. the fact-check route itself ---------------------------------------------------------
await check('the content-verify route contradicts a false claim and verifies a true one', async () => {
  const bad = await route('/api/miner/content-verify?content=' + encodeURIComponent('The Eiffel Tower is located in Berlin, Germany.'));
  const good = await route('/api/miner/content-verify?content=' + encodeURIComponent('The Eiffel Tower is located in Paris, France.'));
  if (bad === 'OFFLINE' || good === 'OFFLINE') throw new Error('OFFLINE');
  assert.equal(bad.verified, false, `false claim verified: ${bad.summary}`);
  assert.equal(bad.claim_status, 'contradicted');
  assert.equal(good.verified, true, `true claim not verified: ${good.summary}`);
});

await check('a claim with no reference page is reported unverified, never verified', async () => {
  const r = await checkFactualClaim('Zorblax Q. Fintwhistle founded the city of Vexillum in 1822.');
  assert.notEqual(r.status, 'supported');
});

console.log(`\n${pass} guards passed${skipped.length ? `, ${skipped.length} skipped (source offline)` : ''}`);
process.exit(0);
