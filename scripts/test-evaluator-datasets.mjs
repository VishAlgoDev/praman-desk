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

// 4. Manifest matches the files on disk.
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
for (const [name, counts] of Object.entries(manifest.intents)) {
  for (const split of ['train', 'val', 'test']) {
    const n = fs.readFileSync(path.join(dir, name, `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).length;
    ok(n === counts[split], `${name} ${split} row count matches the manifest (${n})`);
  }
}
ok(Object.keys(manifest.intents).length === 5, 'the manifest covers the five target intents');

console.log(`\n${pass}/${pass} evaluator dataset assertions passed`);
