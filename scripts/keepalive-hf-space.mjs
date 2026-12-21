#!/usr/bin/env node
/**
 * Keepalive and readiness probe for the Part 2 evaluator Space.
 *
 * A Free HF Space sleeps after inactivity and then answers 503 while it boots, which
 * is indistinguishable from a broken adapter to a grader. This probe wakes the Space,
 * warms each intent runner, and records what it actually observed — no status is
 * written that was not returned by the Space.
 *
 * Exit code 0 only when /health is 200 and every requested intent answered 200.
 *
 * Usage:
 *   node scripts/keepalive-hf-space.mjs
 *   node scripts/keepalive-hf-space.mjs --space https://user-space.hf.space --out evidence/x.json
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : dflt;
};
const SPACE = argOf('space', process.env.PRAMAN_EVAL_SPACE || 'https://karadakash1-praman-sanctions-evaluator.hf.space').replace(/\/$/, '');
const OUT = argOf('out', 'evidence/hf-space-keepalive.json');
const TIMEOUT = Number(argOf('timeout', '30000'));
const INTENTS = (argOf('intents', '') || [
  'PURCHASE_ORDER_VERIFY_GENERAL',
  'INVOICE_LEDGER_RECONCILE_GENERAL',
  'CONTRACT_OBLIGATION_AUDIT_GENERAL',
  'DOCUMENT_AUTHENTICITY_GENERAL',
  'SANCTIONS_SCREENING_MATCH_GENERAL'
].join(',')).split(',').map((s) => s.trim()).filter(Boolean);

// The Space exposes POST /{adapterKey}; adapter keys drop the _GENERAL suffix the
// miner routes use.
const adapterKey = (intent) => intent.replace(/_GENERAL$/, '');

const SAMPLE = {
  PURCHASE_ORDER_VERIFY_GENERAL: 'PO-4471 from Beckhoff Automation lists 200 units at 12.50 each, subtotal 2500.00, tax 200.00, shipping 50.00, grand total 2750.00.',
  INVOICE_LEDGER_RECONCILE_GENERAL: 'Invoice INV-8821 bills 200 units at 12.00 against PO-4471; the ledger shows 2400.00 paid.',
  CONTRACT_OBLIGATION_AUDIT_GENERAL: 'The MSA with Nordwind Logistics requires delivery within 30 days; delivery took 42 days.',
  DOCUMENT_AUTHENTICITY_GENERAL: 'Verify commercial invoice DOC-1a2b3c for PO-4471: recorded digest abc123, recomputed abc123, issuer key present in registry.',
  SANCTIONS_SCREENING_MATCH_GENERAL: 'Screen "Beckhoff Automation" (DE) against the OFAC SDN.'
};

const startedAt = new Date().toISOString();
const evidence = { space: SPACE, started_at: startedAt, timeout_ms: TIMEOUT, health: null, intents: [], warm: false };

async function timed(url, init) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    const body = await res.text().catch(() => '');
    return { status: res.status, ms: Date.now() - t0, body: body.slice(0, 400), retryAfter: res.headers.get('retry-after') };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, error: `${e.constructor.name}: ${e.message}`.slice(0, 200) };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A cold Space returns 503 with Retry-After; wait it out once before declaring failure.
let health = await timed(`${SPACE}/health`, { method: 'GET' });
if (health.status === 503) {
  const waitMs = Math.min(TIMEOUT * 4, Number(health.retryAfter || 0) * 1000 || 20000);
  console.log(`cold start: /health 503, waiting ${waitMs} ms`);
  await sleep(waitMs);
  health = await timed(`${SPACE}/health`, { method: 'GET' });
}
evidence.health = health;
let healthJson = null;
try { healthJson = JSON.parse(health.body); } catch { /* body was not json */ }
if (healthJson) {
  evidence.stage = healthJson.stage ?? null;
  evidence.warm_intents = healthJson.warm_intents ?? null;
  evidence.adapter_hashes = healthJson.adapters ?? null;
}
console.log(`/health ${health.status} in ${health.ms} ms${evidence.stage ? ` (stage ${evidence.stage})` : ''}`);

for (const intent of INTENTS) {
  const url = `${SPACE}/${adapterKey(intent)}`;
  const sample = SAMPLE[intent] || `Evaluate ${intent}`;
  const r = await timed(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: sample, question: sample, intent })
  });
  let verdict = null;
  try { verdict = JSON.parse(r.body)?.verdict ?? null; } catch { /* not json */ }
  evidence.intents.push({ intent, url, status: r.status, ms: r.ms, verdict, error: r.error ?? null, body_head: r.body.slice(0, 160) });
  console.log(`${r.status === 200 ? 'READY ' : 'FAIL  '} ${intent.padEnd(38)} ${r.status} in ${r.ms} ms${verdict ? ` -> ${verdict}` : ''}`);
}

const ok = evidence.health?.status === 200 && evidence.intents.every((i) => i.status === 200);
evidence.finished_at = new Date().toISOString();
evidence.ok = ok;
evidence.ready_intents = evidence.intents.filter((i) => i.status === 200).map((i) => i.intent);
evidence.failing_intents = evidence.intents.filter((i) => i.status !== 200).map((i) => ({ intent: i.intent, status: i.status, error: i.error }));

fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`\n${evidence.ready_intents.length}/${INTENTS.length} intents ready -> ${OUT}`);
process.exit(ok ? 0 : 1);
