#!/usr/bin/env node
// Regression tests for the three Epoch 111 defects, each driven by the exact
// prompt the grader sent.
import { parseFactualRelation, lookupFactualRelation, executeResearchQuery } from '../src/universal-intents.mjs';
import { answerLiquiditySnapshot } from '../src/intelligence/liquidity-snapshot.mjs';
import { checkSlaCompliance } from '../src/intelligence/catalog-expansion-intents.mjs';

let pass = 0;
function ok(cond, label) {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
}

// --- RESEARCH_QUERY_GENERAL: factual questions answer from Wikidata, not papers or RSS
ok(parseFactualRelation('What is the capital of France')?.subject === 'France', 'the capital relation and its subject are parsed');
ok(parseFactualRelation('What is the capital of France?')?.prop === 'P36', 'a trailing question mark does not break the parse');
ok(parseFactualRelation('Investigate formal verification semantics of WebAssembly') === null, 'a research question is not treated as a factual relation');

const fact = await lookupFactualRelation('What is the capital of France');
ok(fact?.value === 'Paris', `Wikidata resolves the capital to Paris (${fact?.value})`);

const res = await executeResearchQuery({ question: 'What is the capital of France' });
ok(res.status === 'ok', 'the factual question is answered');
ok(/Paris/.test(String(res.answer)), 'the answer names Paris');
ok(!/Latest reporting for/.test(String(res.answer)), 'the answer is not a news headline list');
ok(!/Prospect Theory|Few-Shot Learners|Word Representations/.test(JSON.stringify(res.key_findings)), 'no unrelated paper reaches key_findings');
ok((res.key_findings || []).length === 1, 'the factual answer is a single finding, not a paper dump');
ok((res.sources || []).length >= 1 && /wikidata\.org/.test(res.sources[0]), 'the source is the Wikidata entity that was read');

const research = await executeResearchQuery({ query: 'Investigate formal verification semantics of WebAssembly deterministic execution' });
ok(research.status === 'ok' && research.sources.length >= 1, 'a genuine research question still returns sources');
ok(!/Latest reporting for/.test(String(research.answer)), 'a research answer is not news headlines');

// --- LIQUIDITY_DEPTH_VERIFY_GENERAL: inline order size drives a level-by-level fill
const book = await answerLiquiditySnapshot('A synthetic DEL/USDC book at 10:00 UTC contains asks of 10 DEL at 100 and 5 DEL at 110 USDC, then the feed ends. Estimate execution cost for buying 12 DEL.');
ok(book?.ok === true, 'the order book question is answered instead of abstaining');
ok(Number(book.cost) === 1220, `cost is 10x100 + 2x110 = 1,220 (${book?.cost})`);
ok(Number(book.filled_quantity) === 12 && Number(book.unfilled_quantity) === 0, 'the full 12 DEL fills');
ok(Math.abs(Number(book.avg_fill_price) - 101.666667) < 1e-5, `average fill is 101.666667 (${book?.avg_fill_price})`);
ok(book.side === 'buy' && book.order_symbol === 'DEL', 'the verb carries the side and the symbol');
ok(book.verdict === 'FILL_COMPUTED', 'a computed cost is not reported as inconclusive');
ok(/1,220/.test(String(book.summary)) && /101\.66/.test(String(book.summary)), 'the summary states the cost and the average');

const sell = await answerLiquiditySnapshot('Bids of 10 ABC at 50 and 5 ABC at 49. Estimate the proceeds of selling 12 ABC.');
ok(sell?.ok === true && sell.side === 'sell', 'a sell order is read from its verb');
ok(Number(sell.cost) === 10 * 50 + 2 * 49, `sell proceeds are 598 (${sell?.cost})`);

// --- SLA_COMPLIANCE_GENERAL: inline promised versus actual response time
const breach = await checkSlaCompliance({ query: 'SLA promises 4 business hours response; we responded after 6 business hours' });
ok(breach.verdict === 'BREACH' && breach.sla_compliant === false, `a 6h response against a 4h promise is a breach (${breach.verdict})`);
ok(breach.variance_hours === 2 && breach.variance === '+2.00h', `variance is +2h (${breach.variance})`);
ok(breach.resolution_target_minutes === 240 && breach.resolution_observed_minutes === 360, 'both sides are read in minutes');

const met = await checkSlaCompliance({ query: 'SLA promises 4 business hours response; we responded after 2 business hours' });
ok(met.verdict === 'COMPLIANT' && met.variance_hours === -2, `a 2h response meets the promise (${met.verdict})`);

const noActual = await checkSlaCompliance({ query: 'SLA promises 4 business hours response' });
ok(noActual.verdict !== 'COMPLIANT' && noActual.verdict !== 'BREACH', `a promise without an actual does not invent a verdict (${noActual.verdict})`);

console.log(`\n${pass}/${pass} Epoch 111 regression assertions passed`);
