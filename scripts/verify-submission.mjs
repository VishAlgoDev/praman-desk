#!/usr/bin/env node
/**
 * One command that reports whether the Season II Part 2 submission is actually ready.
 *
 * Every check answers PASS, FAIL or PENDING, and PENDING is a first-class state: a check
 * that could not run (no egress, no credential, no receipts yet, a sleeping Space) is
 * reported as PENDING rather than being folded into a pass. Only a FAIL makes the exit code
 * non-zero, so a submission is never blocked by a network the runner does not control — but
 * the PENDING lines stay visible in the output and in the summary count.
 *
 * Checks:
 *   1. live health            the deployed miner answers /api/health with a miner id, SDN
 *                             entries and a loaded comparator
 *   2. live answer fields     the fields PR #42 and PR #43 exist to add are present in live
 *                             answers, not just in the repository
 *   3. manifests + signals    the manifests parse, and the live /api/status lists the intents
 *                             this desk claims to answer
 *   4. truth sources          structural check of eval/truth-sources (no --live: the frozen
 *                             bundle is verified by hash, not refetched)
 *   5. EvalPool rows          structural check of the EvalPool bundle
 *   6. evaluator scripts      the scorer/trainer unit checks
 *   7. paid MCP receipts      evidence/mcp-paid/*.json parse and carry the fields a receipt
 *                             must have; PENDING while the directory is empty
 *   8. HF Space keepalive     the Part 2 evaluator Space answers /health; a 503 means it is
 *                             asleep, which is PENDING, not a failure
 *
 * Usage:
 *   node scripts/verify-submission.mjs
 *   node scripts/verify-submission.mjs --live https://praman-desk-live.vercel.app --json
 *   node scripts/verify-submission.mjs --offline        # local checks only, live ones PENDING
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const OFFLINE = args.includes('--offline');
const AS_JSON = args.includes('--json');
const LIVE = argOf('live', process.env.PRAMAN_LIVE_URL || 'https://praman-desk-live.vercel.app').replace(/\/$/, '');
const SPACE = argOf('space', process.env.PRAMAN_EVAL_SPACE || 'https://karadakash1-praman-sanctions-evaluator.hf.space').replace(/\/$/, '');
const TIMEOUT_MS = Number(argOf('timeout', process.env.PRAMAN_VERIFY_TIMEOUT_MS || 45000));
// Overridable so the receipt rules can be tested against fixtures outside the repo.
const RECEIPTS_DIR = path.resolve(ROOT, argOf('receipts-dir', 'evidence/mcp-paid'));

const rows = [];
function record(status, check, detail = '') {
  rows.push({ status, check, detail });
  if (!AS_JSON) console.log(`${status.padEnd(7)} ${check}${detail ? ` -> ${detail}` : ''}`);
}
const pass = (check, detail) => record('PASS', check, detail);
const fail = (check, detail) => record('FAIL', check, detail);
const pending = (check, detail) => record('PENDING', check, detail);

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body, text };
}

function runLocal(script, runtime = process.execPath) {
  const res = spawnSync(runtime, [script], { cwd: ROOT, encoding: 'utf8', timeout: 15 * 60 * 1000 });
  const out = `${res.stdout || ''}${res.stderr || ''}`.trim().split('\n').filter(Boolean);
  const summaryLine = [...out].reverse().find(l => /passed|sound|checks|rows/i.test(l)) || out[out.length - 1] || '';
  return { status: res.status, last: summaryLine, out };
}

// --- 1. live health -------------------------------------------------------------------------
async function checkLiveHealth() {
  if (OFFLINE) return pending('live health', '--offline, so the deployment was not contacted');
  try {
    const r = await getJson(`${LIVE}/api/health`);
    if (!r.ok || !r.body) return fail('live health', `${LIVE}/api/health answered HTTP ${r.status}`);
    const problems = [];
    if (!r.body.minerId) problems.push('no minerId');
    if (!(Number(r.body.sdnEntriesLoaded) > 0)) problems.push(`sdnEntriesLoaded=${r.body.sdnEntriesLoaded}`);
    if (r.body.wasmLoaded !== true) problems.push(`wasmLoaded=${r.body.wasmLoaded}`);
    if (problems.length) return fail('live health', problems.join(', '));
    return pass('live health', `miner ${r.body.minerId}, ${r.body.sdnEntriesLoaded} SDN entries, comparator loaded`);
  } catch (e) {
    return pending('live health', `deployment unreachable (${String(e.message || e).slice(0, 60)})`);
  }
}

// --- 2. live answer fields (PR #42 and PR #43) ----------------------------------------------
async function checkLiveAnswerFields() {
  if (OFFLINE) return pending('live answer fields', '--offline, so the deployment was not contacted');
  const probes = [
    {
      label: 'PR #43 fare-rule refundable',
      path: '/api/miner/fare-rule?airline=British%20Airways&fare=Basic%20Economy',
      check: (b) => (typeof b.refundable === 'boolean' && b.refundable_known === true
        ? { ok: true, detail: `refundable=${b.refundable}, basis=${b.refundable_basis ?? 'n/a'}` }
        : { ok: false, detail: `refundable=${JSON.stringify(b.refundable)}, refundable_known=${JSON.stringify(b.refundable_known)}` })
    },
    {
      label: 'PR #43 url-safe detections',
      path: '/api/miner/url-safe?url=https%3A%2F%2Fexample.com',
      check: (b) => (typeof b.detections === 'number' && b.verdict === 'SAFE'
        ? { ok: true, detail: `verdict=${b.verdict}, detections=${b.detections}` }
        : { ok: false, detail: `verdict=${JSON.stringify(b.verdict)}, detections=${JSON.stringify(b.detections)}` })
    },
    {
      label: 'PR #42 corporate jurisdiction',
      path: '/api/miner/corporate-registry?name=Microsoft%20Corporation',
      check: (b) => (b.found === true && b.jurisdiction
        ? { ok: true, detail: `jurisdiction=${b.jurisdiction}, lei=${String(b.lei || '').slice(0, 8)}...` }
        : { ok: false, detail: `found=${JSON.stringify(b.found)}, jurisdiction=${JSON.stringify(b.jurisdiction)}` })
    },
    {
      label: 'PR #43 sanctions SDN freshness',
      path: '/api/miner/sanctions-screen?name=Vladimir%20Putin',
      check: (b) => (b.sdn_source && b.sdn_stale === false
        ? { ok: true, detail: `source=${b.sdn_source}, age=${b.sdn_age_hours}h, list=${b.sdn_list_size}` }
        : { ok: false, detail: `source=${JSON.stringify(b.sdn_source)}, sdn_stale=${JSON.stringify(b.sdn_stale)}, age=${JSON.stringify(b.sdn_age_hours)}h` })
    }
  ];
  for (const probe of probes) {
    try {
      const r = await getJson(`${LIVE}${probe.path}`);
      if (!r.ok || !r.body) { fail(probe.label, `HTTP ${r.status}`); continue; }
      const verdict = probe.check(r.body);
      if (verdict.ok) pass(probe.label, verdict.detail);
      else fail(probe.label, verdict.detail);
    } catch (e) {
      pending(probe.label, `probe did not complete (${String(e.message || e).slice(0, 50)})`);
    }
  }
}

// --- 3. manifests and live signals ----------------------------------------------------------
async function checkManifests() {
  const local = runLocal('scripts/validate-manifests.mjs');
  if (local.status === 0) pass('manifests parse', local.last.slice(0, 90));
  else fail('manifests parse', local.last.slice(0, 120));

  if (OFFLINE) return pending('live intent coverage', '--offline, so the deployment was not asked');
  // The manifest is a claim; a prose question with the figures inline is the signal. These
  // are the five intents whose live coverage was widened, asked the way a grader asks.
  const coverage = [
    ['CONTRACT_OBLIGATION_AUDIT_GENERAL', '/api/miner/contract-obligation?question=What%20is%20the%20penalty%20for%2020%20days%20delay%20on%20a%20500000%20USD%20contract%20at%201%20percent%20per%20week%3F',
      b => (Number(b.penalty_amount) > 0 ? { ok: true, detail: `penalty ${b.penalty_amount}` } : { ok: false, detail: `penalty_amount=${JSON.stringify(b.penalty_amount)}` })],
    ['TVL_LOOKUP_GENERAL', '/api/miner/tvl-lookup?protocol=ethereum',
      b => (Number(b.tvl_usd) > 0 ? { ok: true, detail: `tvl $${Math.round(b.tvl_usd).toLocaleString('en-US')} (${b.protocol_or_chain ?? b.protocol})` } : { ok: false, detail: `tvl_usd=${JSON.stringify(b.tvl_usd)}` })],
    ['VALIDATOR_PERFORMANCE_VERIFY_GENERAL', '/api/miner/validator-performance?validator_index=1',
      b => (Number(b.effective_balance) > 0 ? { ok: true, detail: `effective_balance ${b.effective_balance} ${b.effective_balance_unit ?? ''}` } : { ok: false, detail: `effective_balance=${JSON.stringify(b.effective_balance)}` })],
    ['SERVER_UPTIME_MONITOR_GENERAL', '/api/miner/server-uptime?url=https%3A%2F%2Fexample.com',
      b => (b.up === true ? { ok: true, detail: `up, HTTP ${b.status_code ?? b.http_status}` } : { ok: false, detail: `up=${JSON.stringify(b.up)} verdict=${JSON.stringify(b.verdict)}` })],
    ['ACADEMIC_SEARCH_GENERAL', '/api/miner/academic-search?query=Find%20papers%20on%20CRISPR%20gene%20editing',
      b => (Number(b.result_count) > 0 ? { ok: true, detail: `${b.result_count} papers` } : { ok: false, detail: `result_count=${JSON.stringify(b.result_count)} verdict=${JSON.stringify(b.verdict)}` })]
  ];
  for (const [intent, probePath, check] of coverage) {
    try {
      const r = await getJson(`${LIVE}${probePath}`);
      if (!r.ok || !r.body) { fail(`live ${intent}`, `HTTP ${r.status}`); continue; }
      const verdict = check(r.body);
      if (verdict.ok) pass(`live ${intent}`, verdict.detail);
      else fail(`live ${intent}`, verdict.detail);
    } catch (e) {
      pending(`live ${intent}`, `probe did not complete (${String(e.message || e).slice(0, 50)})`);
    }
  }
}

// --- 4-6. repository structural checks ------------------------------------------------------
function checkTruthSources() {
  const r = runLocal('scripts/verify-truth-sources.mjs');
  if (r.status === 0) pass('truth sources structural', r.last.slice(0, 90));
  else fail('truth sources structural', r.last.slice(0, 120));
}

function checkEvalPool() {
  const r = runLocal('scripts/validate-evalpool-rows.mjs');
  if (r.status === 0) pass('EvalPool structural', r.last.slice(0, 90));
  else fail('EvalPool structural', r.last.slice(0, 120));
}

// Windows installs the launcher as `python`, and a Store alias can shadow it; POSIX has
// `python3`. Probe in platform order instead of assuming one name.
function findPython() {
  const candidates = [process.env.PYTHON, ...(process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'])].filter(Boolean);
  const tried = [];
  for (const candidate of [...new Set(candidates)]) {
    const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
    if (probe.status === 0 && String(probe.stdout).trim() === '3') return { python: candidate, tried };
    tried.push(candidate);
  }
  return { python: null, tried };
}

function checkEvaluatorScripts() {
  const { python, tried } = findPython();
  if (!python) return pending('evaluator script checks', `no Python 3 interpreter on PATH (tried ${tried.join(', ') || 'none'})`);
  const r = runLocal('scripts/verify-evaluator-scripts.py', python);
  if (r.status === 0) pass('evaluator script checks', `${r.last.slice(0, 70)} [${python}]`);
  else fail('evaluator script checks', r.last.slice(0, 120));
}

// --- 7. paid MCP receipts -------------------------------------------------------------------
const ESCROW_MODE = 'LIVE_TELEGRAPH_PAID';
const ESCROW_PROOF = 'escrow_receipt_only';
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

// A call paid through the node's escrow 402 scheme is explained without a transaction hash.
// The escrow receipt proves the node wrote an entry and the signal hash proves the miner
// answered, but neither proves the payer was charged, so `settled` must stay false and no
// tx_hash may be claimed. Anything short of that shape is still an unexplained call.
export function isEscrowPaidCall(call) {
  if (!call || typeof call !== 'object') return false;
  return (
    call.mode === ESCROW_MODE &&
    call.payment_proof === ESCROW_PROOF &&
    call.error === null &&
    call.settled !== true &&
    call.tx_hash == null &&
    typeof call.signal_hash === 'string' &&
    TX_HASH.test(call.signal_hash)
  );
}

// Pure so the receipt rules can be exercised without writing evidence into the repo.
export function classifyPaidReceipts(dir) {
  const out = { problems: [], files: 0, totalCalls: 0, settledCalls: 0, escrowCalls: 0, dryRunOnly: true };
  if (!fs.existsSync(dir)) return out;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (!files.length) return out;
  out.files = files.length;
  for (const file of files) {
    let doc = null;
    try {
      doc = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      out.problems.push(`${file}: not JSON`);
      continue;
    }
    // run-paid-mcp-session.mjs writes { date, dry_run, spent_usd, calls: [{ miner_id, ... }] };
    // `calls` is the array of purchases, not a count, and each entry names its miner.
    const problems = [];
    if (!doc.date) problems.push('no date');
    if (!Array.isArray(doc.calls) || !doc.calls.length) problems.push('no calls');
    const calls = Array.isArray(doc.calls) ? doc.calls : [];
    const unnamed = calls.filter((c) => !c || c.miner_id == null);
    if (unnamed.length) problems.push(`${unnamed.length} call(s) with no miner_id`);
    const settled = calls.filter((c) => c && c.settled === true);
    // A call that says it settled has to show the transaction that settled it.
    const unprovenSettlement = settled.filter((c) => !TX_HASH.test(String(c.tx_hash || '')));
    if (unprovenSettlement.length) problems.push(`${unprovenSettlement.length} call(s) claim settled with no transaction hash`);
    const silentFailures = calls.filter(
      (c) => c && c.settled !== true && !c.dry_run && !c.skipped && !c.error && !isEscrowPaidCall(c),
    );
    if (silentFailures.length) problems.push(`${silentFailures.length} call(s) neither settled nor explained`);
    if (doc.dry_run !== true) out.dryRunOnly = false;
    out.totalCalls += calls.length;
    out.settledCalls += settled.filter((c) => TX_HASH.test(String(c.tx_hash || ''))).length;
    out.escrowCalls += calls.filter((c) => isEscrowPaidCall(c)).length;
    if (problems.length) out.problems.push(`${file}: ${problems.join(', ')}`);
  }
  return out;
}

function checkPaidReceipts() {
  const dir = RECEIPTS_DIR;
  if (!fs.existsSync(dir)) return pending('paid MCP receipts', `${path.relative(ROOT, dir) || dir} does not exist; run \`node scripts/run-paid-mcp-session.mjs\` to produce one`);
  const r = classifyPaidReceipts(dir);
  if (!r.files) return pending('paid MCP receipts', 'evidence/mcp-paid holds no .json receipts yet');
  if (r.problems.length) return fail('paid MCP receipts', r.problems.slice(0, 3).join('; '));
  if (r.dryRunOnly) return pending('paid MCP receipts', `${r.files} receipt(s) but all are dry runs, so no paid call is evidenced`);
  const escrow = r.escrowCalls ? `, ${r.escrowCalls} escrow-paid by receipt (settled stays false, no tx_hash claimed)` : '';
  return pass('paid MCP receipts', `${r.files} receipt(s), ${r.totalCalls} call(s), ${r.settledCalls} settled${escrow}`);
}

// --- 8. HF Space keepalive ------------------------------------------------------------------
async function checkSpaceKeepalive() {
  if (OFFLINE) return pending('HF Space keepalive', '--offline, so the Space was not contacted');
  try {
    const r = await getJson(`${SPACE}/health`);
    if (r.ok && r.body) return pass('HF Space keepalive', `HTTP 200${r.body.status ? ` (${r.body.status})` : ''}`);
    if (r.status === 503) return pending('HF Space keepalive', 'HTTP 503: the Space is asleep and boots on the next request');
    return fail('HF Space keepalive', `HTTP ${r.status}`);
  } catch (e) {
    pending('HF Space keepalive', `Space unreachable (${String(e.message || e).slice(0, 50)})`);
  }
}

async function main() {
  await checkLiveHealth();
  await checkLiveAnswerFields();
  await checkManifests();
  checkTruthSources();
  checkEvalPool();
  checkEvaluatorScripts();
  checkPaidReceipts();
  await checkSpaceKeepalive();

  const count = (s) => rows.filter(r => r.status === s).length;
  const summary = `${count('PASS')} pass, ${count('FAIL')} fail, ${count('PENDING')} pending`;
  if (AS_JSON) {
    console.log(JSON.stringify({ live: LIVE, space: SPACE, summary: { pass: count('PASS'), fail: count('FAIL'), pending: count('PENDING') }, checks: rows }, null, 2));
  } else {
    console.log(`\n${summary}`);
    if (count('PENDING')) console.log('PENDING means the check could not run here; it is not a pass.');
  }
  process.exit(count('FAIL') ? 1 : 0);
}

// Importable: the receipt classifier above is a pure function the test suite exercises, so
// main() only runs when this file is the entry point.
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch(e => {
    console.error(`verify-submission crashed: ${e.stack || e}`);
    process.exit(1);
  });
}
