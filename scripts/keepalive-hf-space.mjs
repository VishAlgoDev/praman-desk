#!/usr/bin/env node
/**
 * Keepalive and readiness probe for the Part 2 evaluator Space.
 *
 * A Free HF Space sleeps after inactivity and then answers 503 while it boots, which
 * is indistinguishable from a broken adapter to a grader. This probe wakes the Space,
 * warms each intent runner, and records what it actually observed.
 *
 * An HTTP 200 is not readiness. The executor answers 200 with a per-item runtime
 * error inside results[0].error — "score called with no tokens" arrives that way —
 * so an intent counts as READY only when the body parses, results is non-empty, and
 * results[0] carries a numeric score with no error.
 *
 * Exit code 0 only when /health is 200 and every requested intent is READY.
 *
 * Usage:
 *   node scripts/keepalive-hf-space.mjs
 *   node scripts/keepalive-hf-space.mjs --space https://user-space.hf.space --out evidence/x.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The Space exposes POST /{adapterKey}; adapter keys drop the _GENERAL suffix the
// miner routes use.
export const adapterKey = (intent) => intent.replace(/_GENERAL$/, '');

export const SAMPLE = {
  PURCHASE_ORDER_VERIFY_GENERAL: 'PO-4471 from Beckhoff Automation lists 200 units at 12.50 each, subtotal 2500.00, tax 200.00, shipping 50.00, grand total 2750.00.',
  INVOICE_LEDGER_RECONCILE_GENERAL: 'Invoice INV-8821 bills 200 units at 12.00 against PO-4471; the ledger shows 2400.00 paid.',
  CONTRACT_OBLIGATION_AUDIT_GENERAL: 'The MSA with Nordwind Logistics requires delivery within 30 days; delivery took 42 days.',
  DOCUMENT_AUTHENTICITY_GENERAL: 'Verify commercial invoice DOC-1a2b3c for PO-4471: recorded digest abc123, recomputed abc123, issuer key present in registry.',
  SANCTIONS_SCREENING_MATCH_GENERAL: 'Screen "Beckhoff Automation" (DE) against the OFAC SDN.'
};

/** The executor's request shape. Text is tokenised by the Space, not by the caller. */
export const payloadFor = (sample) => ({ batch: [{ prompt: sample }] });

/**
 * Decide readiness from a parsed executor response.
 * A 200 with an error inside results[0] is a failure, not a ready adapter.
 */
export function evaluateResult(status, json, transportError) {
  if (transportError) return { ready: false, error: transportError, score: null };
  if (status !== 200) return { ready: false, error: `HTTP ${status}`, score: null };
  if (!json || !Array.isArray(json.results) || json.results.length === 0) {
    return { ready: false, error: 'response carried no results array', score: null };
  }
  const first = json.results[0] || {};
  if (first.error) return { ready: false, error: String(first.error), score: null };
  if (typeof first.score !== 'number' || !Number.isFinite(first.score)) {
    return { ready: false, error: `results[0].score is not numeric: ${JSON.stringify(first.score)}`, score: null };
  }
  return { ready: true, error: null, score: first.score };
}

/** POST one intent's sample and report readiness. `fetchImpl` is injectable for tests. */
export async function probeIntent({ fetchImpl = fetch, space, intent, sample, timeout = 30000 }) {
  const url = `${space}/${adapterKey(intent)}`;
  const body = payloadFor(sample ?? SAMPLE[intent] ?? `Evaluate ${intent}`);
  const t0 = Date.now();
  let status = 0;
  let json = null;
  let transportError = null;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout)
    });
    status = res.status;
    const text = await res.text();
    try { json = JSON.parse(text); } catch { transportError = `non-JSON body: ${text.slice(0, 160)}`; }
  } catch (e) {
    transportError = `${e.constructor.name}: ${e.message}`.slice(0, 200);
  }
  const verdict = evaluateResult(status, json, transportError);
  return { intent, url, payload: body, status, ms: Date.now() - t0, ...verdict };
}

async function main() {
  const argv = process.argv.slice(2);
  const argOf = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i > -1 ? argv[i + 1] : dflt; };
  const SPACE = argOf('space', process.env.PRAMAN_EVAL_SPACE || 'https://karadakash1-praman-sanctions-evaluator.hf.space').replace(/\/$/, '');
  const OUT = argOf('out', 'evidence/hf-space-keepalive.json');
  const TIMEOUT = Number(argOf('timeout', '30000'));
  const INTENTS = (argOf('intents', '') || Object.keys(SAMPLE).join(',')).split(',').map((s) => s.trim()).filter(Boolean);

  const evidence = { space: SPACE, started_at: new Date().toISOString(), timeout_ms: TIMEOUT, health: null, intents: [], ok: false };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const healthOnce = async () => {
    const t0 = Date.now();
    try {
      const res = await fetch(`${SPACE}/health`, { signal: AbortSignal.timeout(TIMEOUT) });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: res.status, ms: Date.now() - t0, retryAfter: res.headers.get('retry-after'), json };
    } catch (e) {
      return { status: 0, ms: Date.now() - t0, error: `${e.constructor.name}: ${e.message}`, json: null };
    }
  };

  // A cold Space returns 503 with Retry-After; wait it out once before declaring failure.
  let health = await healthOnce();
  if (health.status === 503) {
    const waitMs = Math.min(TIMEOUT * 4, Number(health.retryAfter || 0) * 1000 || 20000);
    console.log(`cold start: /health 503, waiting ${waitMs} ms`);
    await sleep(waitMs);
    health = await healthOnce();
  }
  evidence.health = { status: health.status, ms: health.ms, error: health.error ?? null, stage: health.json?.stage ?? null, warm_intents: health.json?.warm_intents ?? null };
  console.log(`/health ${health.status} in ${health.ms} ms${health.json?.stage ? ` (stage ${health.json.stage})` : ''}`);

  for (const intent of INTENTS) {
    const r = await probeIntent({ space: SPACE, intent, timeout: TIMEOUT });
    evidence.intents.push(r);
    console.log(`${r.ready ? 'READY ' : 'FAIL  '} ${intent.padEnd(38)} ${r.status} in ${r.ms} ms${r.ready ? ` -> score ${r.score}` : ` -> ${r.error}`}`);
  }

  evidence.finished_at = new Date().toISOString();
  evidence.ok = evidence.health.status === 200 && evidence.intents.every((i) => i.ready);
  evidence.ready_intents = evidence.intents.filter((i) => i.ready).map((i) => i.intent);
  evidence.failing_intents = evidence.intents.filter((i) => !i.ready).map((i) => ({ intent: i.intent, status: i.status, error: i.error }));

  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`\n${evidence.ready_intents.length}/${INTENTS.length} intents ready -> ${OUT}`);
  process.exit(evidence.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
