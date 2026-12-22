#!/usr/bin/env node
// Self-test for the Part 2 evaluator datasets: the builder is deterministic, the
// shipped sets pass the audit, and the audit is not vacuous — it must reject a
// Part-1-style fixture where the split marker is written into the prompt.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

let pass = 0;
const ok = (cond, label) => {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
};

const root = process.cwd();
const dir = path.resolve('eval-data/part2');

// 1. Shipped datasets pass the audit.
execFileSync(process.execPath, ['scripts/check-evaluator-leakage.mjs'], { stdio: 'pipe' });
ok(true, 'the shipped datasets pass every leakage check');

// 2. The builder is deterministic: same seed, same bytes.
const hashTree = () => {
  const h = createHash('sha256');
  for (const intent of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, intent);
    if (!fs.statSync(p).isDirectory()) continue;
    for (const f of fs.readdirSync(p).sort()) h.update(fs.readFileSync(path.join(p, f)));
  }
  return h.digest('hex');
};
const before = hashTree();
execFileSync(process.execPath, ['scripts/build-evaluator-datasets-part2.mjs'], { stdio: 'pipe' });
ok(hashTree() === before, 'regenerating the datasets reproduces them byte for byte');

// 3. The audit rejects the Part 1 defect: "-TR-" in train and "-VA-" in val.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leak-'));
const intent = 'PURCHASE_ORDER_VERIFY_GENERAL';
fs.mkdirSync(path.join(tmp, intent), { recursive: true });
const row = (split, i, marker) => JSON.stringify({
  prompt: `PO-${marker}-${i} from Beckhoff Automation lists 10 units at 5.00 each, subtotal 50.00, tax 0.00, shipping 0.00, grand total 50.00.`,
  chosen: JSON.stringify({ verdict: 'VERIFIED', po_number: `PO-${marker}-${i}`, summary: 'verified' }),
  rejected: JSON.stringify({ verdict: 'DISCREPANCY_DETECTED', po_number: `PO-${marker}-${i}`, summary: 'wrong' }),
  label: 'VERIFIED',
  hard_negative: false,
  family: `f${i}`
});
fs.writeFileSync(path.join(tmp, intent, 'train.jsonl'), Array.from({ length: 40 }, (_, i) => row('train', i, 'TR')).join('\n'));
fs.writeFileSync(path.join(tmp, intent, 'val.jsonl'), Array.from({ length: 20 }, (_, i) => row('val', i, 'VA')).join('\n'));
fs.writeFileSync(path.join(tmp, intent, 'test.jsonl'), Array.from({ length: 20 }, (_, i) => row('test', i, 'VA')).join('\n'));

let rejected = false;
let output = '';
try {
  execFileSync(process.execPath, ['scripts/check-evaluator-leakage.mjs', tmp], { stdio: 'pipe' });
} catch (e) {
  rejected = true;
  output = String(e.stdout || '');
}
ok(rejected, 'the audit rejects a dataset whose ids carry the split marker');
ok(/split marker/i.test(output) && /FAIL/.test(output), 'the rejection names the split-marker defect');
fs.rmSync(tmp, { recursive: true, force: true });

// 3b. The audit rejects a giveaway rejected answer: a summary that says "Incorrect:"
// must never pass, because that is a meta token a model can read instead of judging.
const pairFixture = (dir, mutate) => {
  fs.mkdirSync(path.join(dir, intent), { recursive: true });
  const base = (i) => {
    const po = `PO-${i}`;
    const chosen = { verdict: 'VERIFIED', po_number: po, summary: `PO ${po} (Beckhoff Automation): subtotal 50.00, tax 0.00, freight 0.00, total 50.00. The arithmetic reconciles.` };
    const rejected = { verdict: 'DISCREPANCY_DETECTED', po_number: po, summary: `PO ${po} (Beckhoff Automation): subtotal 50.00, tax 0.00, freight 0.00, total 50.00. The arithmetic does not reconcile.` };
    return {
      prompt: `PO-${i} from Beckhoff Automation lists 10 units at 5.00 each, subtotal 50.00, tax 0.00, freight 0.00, grand total 50.00.`,
      chosen: JSON.stringify(chosen),
      rejected: JSON.stringify(rejected),
      label: 'VERIFIED',
      rejected_label: 'DISCREPANCY_DETECTED',
      label_kind: 'preference_pair',
      hard_negative: false,
      family: `f${i}`
    };
  };
  const rows = (n, off) => Array.from({ length: n }, (_, i) => mutate(base(off + i), off + i));
  fs.writeFileSync(path.join(dir, intent, 'train.jsonl'), rows(40, 0).map((r) => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(path.join(dir, intent, 'val.jsonl'), rows(20, 40).map((r) => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(path.join(dir, intent, 'test.jsonl'), rows(20, 60).map((r) => JSON.stringify(r)).join('\n'));
};

const expectRejected = (name, mutate, needle) => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-'));
  pairFixture(dir2, mutate);
  let rejectedRun = false;
  let out = '';
  try {
    execFileSync(process.execPath, ['scripts/check-evaluator-leakage.mjs', dir2], { stdio: 'pipe' });
  } catch (e) {
    rejectedRun = true;
    out = String(e.stdout || '');
  }
  ok(rejectedRun && new RegExp(needle, 'i').test(out), name);
  fs.rmSync(dir2, { recursive: true, force: true });
};

expectRejected('the audit rejects a rejected answer that says "Incorrect:"', (r) => {
  const j = JSON.parse(r.rejected);
  j.summary = 'Incorrect: the record does not support this verdict for this case.';
  return { ...r, rejected: JSON.stringify(j) };
}, 'giveaway');

expectRejected('the audit rejects a rejected verdict from another intent', (r) => {
  const j = JSON.parse(r.rejected);
  j.verdict = 'MATCH';
  return { ...r, rejected: JSON.stringify(j) };
}, 'label set');

expectRejected('the audit rejects a pair whose key sets differ', (r) => {
  const j = JSON.parse(r.rejected);
  j.extra_field = 1;
  return { ...r, rejected: JSON.stringify(j) };
}, 'key set');

expectRejected('the audit rejects a pair whose evidence body differs', (r) => {
  const j = JSON.parse(r.rejected);
  j.summary = `PO ${r.prompt.match(/PO-\d+/)[0]} (Beckhoff Automation): subtotal 51.00, tax 0.00, freight 0.00, total 51.00. The arithmetic does not reconcile.`;
  return { ...r, rejected: JSON.stringify(j) };
}, 'evidence body');

// 4. Manifest matches the files on disk.
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
for (const [name, counts] of Object.entries(manifest.intents)) {
  for (const split of ['train', 'val', 'test']) {
    const n = fs.readFileSync(path.join(dir, name, `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).length;
    ok(n === counts[split], `${name} ${split} row count matches the manifest (${n})`);
  }
}
ok(Object.keys(manifest.intents).length === 5, 'the manifest covers the five target intents');

// 5. The prose sets: audited, deterministic, and provably disjoint from the sealed OOD set.
const proseDir = path.resolve('eval-data/part2-prose');
execFileSync(process.execPath, ['scripts/check-evaluator-leakage.mjs', proseDir], { stdio: 'pipe' });
ok(true, 'the prose datasets pass every leakage check');

const hashProse = () => {
  const h = createHash('sha256');
  for (const intentName of fs.readdirSync(proseDir).sort()) {
    const p = path.join(proseDir, intentName);
    if (!fs.statSync(p).isDirectory()) continue;
    for (const f of fs.readdirSync(p).sort()) h.update(fs.readFileSync(path.join(p, f)));
  }
  return h.digest('hex');
};
const proseBefore = hashProse();
execFileSync(process.execPath, ['scripts/build-evaluator-datasets-part2-prose.mjs'], { stdio: 'pipe' });
ok(hashProse() === proseBefore, 'regenerating the prose datasets reproduces them byte for byte');

// The overlap has to be zero: the sealed OOD set is the only honest measure of whether the
// adapter generalises to prose, so a training prompt that shares a five-word run with it would
// turn that measurement into a memorisation check.
const fiveGrams = (text) => {
  const w = String(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i + 5 <= w.length; i += 1) out.add(w.slice(i, i + 5).join(' '));
  return out;
};
const oodGrams = new Set();
const oodDir = path.resolve('eval-data/part2-ood');
for (const file of fs.readdirSync(oodDir).filter((f) => f.endsWith('.jsonl'))) {
  for (const line of fs.readFileSync(path.join(oodDir, file), 'utf8').split('\n').filter(Boolean)) {
    for (const g of fiveGrams(JSON.parse(line).prompt)) oodGrams.add(g);
  }
}
let proseRows = 0;
let overlaps = 0;
for (const intentName of fs.readdirSync(proseDir)) {
  const p = path.join(proseDir, intentName);
  if (!fs.statSync(p).isDirectory()) continue;
  for (const split of ['train', 'val', 'test']) {
    for (const line of fs.readFileSync(path.join(p, `${split}.jsonl`), 'utf8').split('\n').filter(Boolean)) {
      proseRows += 1;
      for (const g of fiveGrams(JSON.parse(line).prompt)) if (oodGrams.has(g)) overlaps += 1;
    }
  }
}
ok(overlaps === 0, `no prose prompt shares a five-word run with the sealed OOD set (${proseRows} rows)`);

// The trainer's gate rejects a set where one rejected answer is reused across rows, so the
// answers have to be distinct: each one embeds its own case facts.
for (const intentName of fs.readdirSync(proseDir)) {
  const p = path.join(proseDir, intentName);
  if (!fs.statSync(p).isDirectory()) continue;
  const rows = ['train', 'val', 'test'].flatMap((split) => fs.readFileSync(path.join(p, `${split}.jsonl`), 'utf8')
    .split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  ok(new Set(rows.map((r) => r.prompt)).size === rows.length, `${intentName} prose prompts are all distinct`);
  ok(new Set(rows.map((r) => r.rejected)).size === rows.length, `${intentName} prose rejected answers are all distinct`);
}

const proseManifest = JSON.parse(fs.readFileSync(path.join(proseDir, 'manifest.json'), 'utf8'));
for (const [name, counts] of Object.entries(proseManifest.intents)) {
  ok(counts.test >= 200, `${name} sealed test split holds at least 200 rows (${counts.test})`);
  for (const split of ['train', 'val', 'test']) {
    const n = fs.readFileSync(path.join(proseDir, name, `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).length;
    ok(n === counts[split], `${name} prose ${split} row count matches the manifest (${n})`);
  }
}

console.log(`\n${pass}/${pass} evaluator dataset assertions passed`);
