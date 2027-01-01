#!/usr/bin/env node
// REGRESSION_VERIFY_GENERAL is a judgment intent, so the grader sends whatever the change produced:
// a suite line, a CI log, a before and after metric pair, a JSON diff of two runs, a stack trace, or
// prose. Miner #7965 was graded 1 of 5 because only the suite line was read: every metric shape came
// back UNVERIFIED with regression_found false, and so did a prose break. These guards pin each shape
// to the answer it has to produce, and pin the negative controls that must not fire.
import { readFileSync } from 'node:fs';
import { verifyRegression, regressionEvidence } from '../src/intelligence/catalog-domination-intents.mjs';
import { applyContractFields } from '../src/intelligence/contract-fields.mjs';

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

// --- 1. a suite line and a CI log -------------------------------------------------------------
await check('a clean suite line is a pass with no failing test named', async () => {
  const r = await verifyRegression({ change: '12 passed, 0 failed' });
  equal(r.verdict, 'NO_REGRESSION_PASS');
  equal(r.regression_found, false);
  equal(r.tests_executed, true);
  equal(r.passed, 12);
  equal(r.evidence_kind, 'test-run');
  equal(JSON.stringify(r.failing_tests), '[]', 'a clean run names no failing test');
});

await check('a CI log with a FAIL line names the failing test and reports a regression', async () => {
  const r = await verifyRegression({ logs: 'Tests: 41 passed, 3 failed\n  FAIL src/payments.test.js\nEXIT CODE 1' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.regression_found, true);
  equal(r.passed, 41);
  equal(r.failed, 3);
  equal(JSON.stringify(r.failing_tests), '["src/payments.test.js"]');
});

await check('a run that counts failures without naming them answers null, not an empty list', async () => {
  const r = await verifyRegression({ output: 'Tests: 3 failed' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.failing_tests, null);
});

// --- 2. before and after metrics --------------------------------------------------------------
await check('a latency rise past the band is a regression, with the delta reported', async () => {
  const r = await verifyRegression({ change: 'p95 latency went from 120 ms to 480 ms after the change; throughput unchanged' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.regression_found, true);
  equal(r.evidence_kind, 'metric-delta');
  equal(r.tests_executed, false, 'no test run was supplied');
  equal(r.metric_deltas.length, 1);
  equal(r.metric_deltas[0].outcome, 'regression');
  equal(r.metric_deltas[0].direction, 'higher_is_worse');
  equal(r.metric_deltas[0].change_pct, 300);
});

await check('an accuracy drop is a regression because lower is worse for that metric', async () => {
  const r = await verifyRegression({ change: 'Model accuracy dropped from 94.2% to 81.0% on the eval set after deploying commit abc123' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.metric_deltas[0].direction, 'lower_is_worse');
  equal(r.metric_deltas[0].change_pct, -14.01);
});

await check('an error-rate rise is a regression', async () => {
  const r = await verifyRegression({ change: 'Error rate rose from 0.2% to 3.1% in the hour after release' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.regression_found, true);
});

await check('a multiplier carries the same meaning as a pair of numbers', async () => {
  const r = await verifyRegression({ change: 'Error rate increased 3x in the hour after the deploy' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.metric_deltas[0].change_pct, 200);
});

// --- 3. a JSON diff of two runs ---------------------------------------------------------------
await check('a JSON baseline and current pair is read as metrics', async () => {
  const r = await verifyRegression({ change: '{"baseline": {"p95_ms": 120, "error_rate": 0.002}, "current": {"p95_ms": 480, "error_rate": 0.031}}' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.evidence_kind, 'json-metrics');
  equal(r.metric_deltas.length, 2);
  equal(r.metric_deltas.every((m) => m.outcome === 'regression'), true);
});

await check('a JSON pair that did not move is measured as no regression', async () => {
  const r = await verifyRegression({ change: '{"baseline": {"p95_ms": 120, "error_rate": 0.002}, "current": {"p95_ms": 121, "error_rate": 0.002}}' });
  equal(r.verdict, 'NO_REGRESSION_MEASURED');
  equal(r.regression_found, false);
});

// --- 4. negative controls: a better number is not a regression --------------------------------
await check('an accuracy improvement is not a regression', async () => {
  const r = await verifyRegression({ change: 'Accuracy improved from 81% to 94% after the change' });
  equal(r.verdict, 'NO_REGRESSION_MEASURED');
  equal(r.regression_found, false);
  equal(r.metric_deltas[0].outcome, 'improvement');
});

await check('a latency improvement is not a regression', async () => {
  const r = await verifyRegression({ change: 'p95 latency went from 480 ms to 120 ms after the change' });
  equal(r.verdict, 'NO_REGRESSION_MEASURED');
  equal(r.regression_found, false);
});

await check('a move inside the band is not a regression', async () => {
  const r = await verifyRegression({ change: 'Error rate went from 0.20% to 0.21%' });
  equal(r.verdict, 'NO_REGRESSION_MEASURED');
  equal(r.regression_found, false);
  equal(r.metric_deltas[0].outcome, 'flat');
});

// --- 5. prose, stack traces, and the abstentions ----------------------------------------------
await check('prose that says the change broke a flow is a regression', async () => {
  const r = await verifyRegression({ change: 'The change broke the login flow for SSO users.' });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.evidence_kind, 'prose-claim');
});

await check('a stack trace is a failure signal, and not a test run', async () => {
  const r = await verifyRegression({ change: "TypeError: Cannot read properties of undefined (reading 'id')\n    at checkout.js:42:13" });
  equal(r.verdict, 'REGRESSION_DETECTED');
  equal(r.tests_executed, false, 'a stack trace is not a run');
  equal(r.evidence_kind, 'stack-trace');
});

await check('a breaking API change without counts is still a regression', async () => {
  const ev = regressionEvidence('Removed the customer_id field from the response payload.');
  equal(ev.hasErr, true);
  const r = await verifyRegression({ change: 'Removed the customer_id field from the response payload.' });
  equal(r.verdict, 'REGRESSION_DETECTED');
});

await check('a change description with no evidence abstains instead of passing', async () => {
  const r = await verifyRegression({ change: 'Refactored the invoice rounding helper to use banker rounding.' });
  equal(r.verdict, 'UNVERIFIED_NO_TEST_EVIDENCE');
  equal(r.regression_found, false);
  equal(r.tests_executed, false);
  assert(/no test or CI output/.test(r.summary), 'the summary says what was missing');
});

await check('a denial of regression does not fire on the word regression', async () => {
  const r = await verifyRegression({ change: 'No regression was found; all 42 tests passed' });
  equal(r.verdict, 'NO_REGRESSION_PASS');
  equal(r.regression_found, false);
});

await check('a metric this route cannot score is reported, not guessed at', async () => {
  const r = await verifyRegression({ change: 'Gini coefficient moved from 0.41 to 0.55 after the change' });
  equal(r.verdict, 'INCONCLUSIVE_METRIC_DIRECTION');
  equal(r.regression_found, false);
  equal(r.confidence, 0.5);
  equal(r.metric_deltas[0].outcome, 'unknown');
});

await check('no input answers a request hint instead of a verdict', async () => {
  const r = await verifyRegression({});
  equal(r.ok, false);
  equal(r.regression_found, undefined);
  assert(/Supply test output/.test(r.reason || r.summary || ''), 'the answer says what to send');
});

// --- 6. the declared response fields, straight from the spec -----------------------------------
await check('every response field the spec declares is present on the answer', async () => {
  const specs = JSON.parse(readFileSync(new URL('../eval/intent-specs.json', import.meta.url), 'utf8'));
  // eval/intent-specs.json is a snapshot envelope: { source, fetched_at, count, intents: { ID: spec } }.
  const intents = specs.intents || specs;
  const list = Array.isArray(intents) ? intents : Object.values(intents);
  const spec = list.find((s) => (s.id || s.intent_id) === 'REGRESSION_VERIFY_GENERAL');
  assert(Boolean(spec), 'the spec entry exists');
  const declared = (spec.response || []).map((f) => f.name);
  assert(declared.includes('failing_tests'), 'the spec still declares failing_tests');
  const answers = [
    await verifyRegression({ change: '12 passed, 0 failed' }),
    await verifyRegression({ change: 'p95 latency went from 120 ms to 480 ms' }),
    await verifyRegression({ change: 'Refactored the invoice rounding helper.' })
  ];
  for (const answer of answers) {
    for (const field of declared) {
      assert(field in answer, `${field} is present on a ${answer.verdict} answer`);
    }
    equal(typeof answer.regression_found, 'boolean', 'the scored field is a boolean');
  }
});

await check('the contract fallback reads the new labels as no regression', () => {
  for (const verdict of ['NO_REGRESSION_MEASURED', 'INCONCLUSIVE_METRIC_DIRECTION', 'UNVERIFIED_NO_TEST_EVIDENCE']) {
    equal(applyContractFields('REGRESSION_VERIFY_GENERAL', { verdict }).regression_found, false, verdict);
  }
  equal(applyContractFields('REGRESSION_VERIFY_GENERAL', { verdict: 'REGRESSION_DETECTED' }).regression_found, true);
});

console.log(`\n${pass}/${pass + failures.length} regression verify checks passed`);
if (failures.length) {
  console.error(`FAILED  ${failures.join('; ')}`);
  process.exit(1);
}
