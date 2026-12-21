#!/usr/bin/env node
// Unit checks for the evaluator keepalive probe. A 200 response is not readiness:
// the executor reports per-item failures inside results[0].error while still
// answering 200, so these cases pin the difference between "reachable" and "ready".
import { adapterKey, evaluateResult, payloadFor, probeIntent } from './keepalive-hf-space.mjs';

let pass = 0;
const ok = (cond, label) => {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
};

const SPACE = 'https://space.example';
const INTENT = 'PURCHASE_ORDER_VERIFY_GENERAL';

// (a) 200 carrying a runtime error must not count as ready.
{
  const body = { results: [{ error: 'wasm/runtime: score called with no tokens — the text was not tokenised' }] };
  const verdict = evaluateResult(200, body);
  ok(verdict.ready === false, '200 with results[0].error is not ready');
  ok(/score called with no tokens/.test(verdict.error), 'the exact runtime error is reported');
}

// (b) 200 carrying a numeric score is ready.
{
  const verdict = evaluateResult(200, { results: [{ score: 1065658446 }] });
  ok(verdict.ready === true && verdict.score === 1065658446, '200 with a numeric score is ready');
}

// (c) the request payload is the batch shape the executor accepts.
{
  const p = payloadFor('PO-4471 lists 200 units at 12.50 each.');
  ok(Array.isArray(p.batch) && p.batch.length === 1, 'payload carries a batch array');
  ok(typeof p.batch[0].prompt === 'string', 'batch item carries prompt');
  ok(!('question' in p) && !('intent' in p), 'payload has no flat question or intent keys');
  ok(adapterKey(INTENT) === 'PURCHASE_ORDER_VERIFY', 'adapter key drops the _GENERAL suffix');
}

// (d) probeIntent sends the batch body and surfaces a runtime error as failure.
{
  let seen = null;
  const mock = async (url, init) => {
    seen = { url, init };
    return {
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify({ results: [{ error: 'wasm/runtime: score called with no tokens — the text was not tokenised' }] })
    };
  };
  const r = await probeIntent({ fetchImpl: mock, space: SPACE, intent: INTENT, sample: 'sample text', timeout: 1000 });
  ok(seen.url === `${SPACE}/PURCHASE_ORDER_VERIFY`, 'probe posts to /{adapterKey}');
  const sent = JSON.parse(seen.init.body);
  ok(Array.isArray(sent.batch) && sent.batch[0].prompt === 'sample text', 'probe sends { batch: [{ prompt }] }');
  ok(r.ready === false && /no tokens/.test(r.error), 'probe reports the runtime error, not readiness');
  ok(r.status === 200, 'probe keeps the HTTP status alongside the error');
}

// (e) probeIntent reports readiness on a numeric score.
{
  const mock = async () => ({ status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ results: [{ score: 0.91 }] }) });
  const r = await probeIntent({ fetchImpl: mock, space: SPACE, intent: INTENT, sample: 'x' });
  ok(r.ready === true && r.score === 0.91, 'probe reports ready on a numeric score');
}

// (f) transport failure and empty results are failures.
{
  const boom = async () => { throw new TypeError('fetch failed'); };
  const r = await probeIntent({ fetchImpl: boom, space: SPACE, intent: INTENT, sample: 'x' });
  ok(r.ready === false && /fetch failed/.test(r.error), 'transport failure is not ready');
  const empty = evaluateResult(200, { results: [] });
  ok(empty.ready === false && /no results/.test(empty.error), 'empty results is not ready');
  const nonNumeric = evaluateResult(200, { results: [{ score: 'high' }] });
  ok(nonNumeric.ready === false, 'a non-numeric score is not ready');
}

console.log(`\n${pass}/${pass} keepalive probe assertions passed`);
