import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildPlan, messageFor, resolveSubmitter, splitByIntent } from './submit-verified-evalpool.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const verifiedDir = path.join(rootDir, 'eval-data', 'verified');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

check('splits a multi-intent file into one body per intent', () => {
  const text = [
    '{"intent":"A","prompt":"p1","chosen":"c1","rejected":"r1"}',
    '{"intent":"B","prompt":"p2","chosen":"c2","rejected":"r2"}',
    '{"intent":"A","prompt":"p3","chosen":"c3","rejected":"r3"}'
  ].join('\n') + '\n';
  const groups = splitByIntent(text, 'fixture.jsonl');
  assert(groups.length === 2, `expected 2 groups, got ${groups.length}`);
  const a = groups.find(g => g.intentId === 'A');
  assert(a.rows === 2, `A should hold 2 rows, got ${a.rows}`);
  assert(a.body.toString('utf8').endsWith('\n'), 'body must end with a newline');
  assert(a.bodySha256 === sha256(a.body), 'body sha256 must hash the exact bytes posted');
  return '2 groups, 3 rows';
});

check('rejects a row with no intent', () => {
  try {
    splitByIntent('{"prompt":"p"}\n', 'broken.jsonl');
  } catch (err) {
    assert(/no intent field/.test(err.message), `unexpected message: ${err.message}`);
    return 'threw on the missing intent';
  }
  throw new Error('a row without an intent was accepted');
});

check('signs the documented eval-pool message', () => {
  const msg = messageFor({ intentId: 'ACADEMIC_SEARCH_GENERAL', bodySha256: 'ab'.repeat(32), nonce: 'cd'.repeat(16) });
  const expected = [
    'Telegraph eval-pool submission v1',
    'intent_id: ACADEMIC_SEARCH_GENERAL',
    `body_sha256: ${'ab'.repeat(32)}`,
    `nonce: ${'cd'.repeat(16)}`,
    'chain_id: 11155111'
  ].join('\n');
  assert(msg === expected, 'message does not match the v1 format');
  return 'exact v1 format';
});

check('plans the whole verified corpus', () => {
  const plan = buildPlan({ dir: verifiedDir });
  assert(plan.files === 8, `expected 8 files, got ${plan.files}`);
  assert(plan.groups.length === 12, `expected 12 intent groups, got ${plan.groups.length}`);
  assert(plan.rows === 2207, `expected 2207 rows, got ${plan.rows}`);
  assert(plan.netNew === 2207, `with no live rows the plan must be 2207 net-new, got ${plan.netNew}`);
  return `${plan.files} files, ${plan.groups.length} groups, ${plan.rows} rows`;
});

check('counts net-new only where a live row cannot predate the corpus', () => {
  const corpusAt = '2026-12-22T09:54:54Z';
  const older = buildPlan({
    dir: verifiedDir,
    builtAt: () => corpusAt,
    liveRows: [
      { intent_id: 'ACADEMIC_SEARCH_GENERAL', status: 'eligible', created_at: '2026-12-20T18:40:53Z' },
      { intent_id: 'ACADEMIC_SEARCH_GENERAL', status: 'eligible', created_at: '2026-12-20T18:40:53Z' }
    ]
  });
  const academic = older.groups.find(g => g.intentId === 'ACADEMIC_SEARCH_GENERAL');
  assert(academic.liveEligible === 2, `expected 2 live rows, got ${academic.liveEligible}`);
  assert(academic.overlapPossible === false, 'an older live row must not be treated as a possible duplicate');
  assert(academic.netNew === 350, `expected 350 net-new, got ${academic.netNew}`);

  const newer = buildPlan({
    dir: verifiedDir,
    builtAt: () => corpusAt,
    liveRows: [{ intent_id: 'ACADEMIC_SEARCH_GENERAL', status: 'eligible', created_at: '2026-12-23T00:00:00Z' }]
  });
  const academicNewer = newer.groups.find(g => g.intentId === 'ACADEMIC_SEARCH_GENERAL');
  assert(academicNewer.overlapPossible === true, 'a live row newer than the corpus must be treated as a possible duplicate');
  assert(academicNewer.netNew === 349, `expected 349 net-new, got ${academicNewer.netNew}`);
  return 'older ignored, newer counted as overlap';
});

check('ignores superseded live rows', () => {
  const plan = buildPlan({
    dir: verifiedDir,
    builtAt: () => '2026-12-22T09:54:54Z',
    liveRows: [{ intent_id: 'CVE_LOOKUP_CVSS', status: 'superseded', created_at: '2026-12-23T00:00:00Z' }]
  });
  const cve = plan.groups.find(g => g.intentId === 'CVE_LOOKUP_CVSS');
  assert(cve.liveEligible === 0, `a superseded row was counted, got ${cve.liveEligible}`);
  return 'superseded excluded';
});

check('hashes every group body independently', () => {
  const plan = buildPlan({ dir: verifiedDir });
  const hashes = new Set(plan.groups.map(g => g.bodySha256));
  assert(hashes.size === plan.groups.length, 'two groups hash to the same body');
  const fx = plan.groups.filter(g => g.file === 'fx_reference_rates.jsonl');
  assert(fx.length === 4, `expected 4 fx groups, got ${fx.length}`);
  assert(new Set(fx.map(g => g.bodySha256)).size === 4, 'fx groups share a body hash');
  return `${plan.groups.length} distinct bodies`;
});

check('dry run does not touch the wallet', () => {
  const envPath = path.join(rootDir, '.env');
  const before = fs.existsSync(envPath) ? fs.statSync(envPath).mtimeMs : null;
  const saved = process.env.CONTRIBUTOR_ADDRESS;
  delete process.env.CONTRIBUTOR_ADDRESS;
  const submitter = resolveSubmitter(undefined);
  if (saved !== undefined) process.env.CONTRIBUTOR_ADDRESS = saved;
  const after = fs.existsSync(envPath) ? fs.statSync(envPath).mtimeMs : null;
  assert(before === after, '.env was created or modified by the dry run');
  assert(submitter === null || /^0x[0-9a-fA-F]{40}$/.test(submitter), `unexpected submitter ${submitter}`);
  return submitter ? 'read from .env' : 'no wallet created';
});

console.log(`\n${passed}/${passed + failed} submit-verified-evalpool checks passed`);
if (failed > 0) process.exit(1);
