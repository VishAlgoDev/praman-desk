#!/usr/bin/env node
/**
 * Gate a Part 2 adapter metrics file before it is quoted anywhere.
 *
 * Part 1 shipped "val_accuracy: 1" on data whose split marker sat in the prompt.
 * This gate cannot tell whether a model is good, but it can refuse a claim that is
 * unevidenced: it recomputes the dataset digest from the files on disk, requires a
 * sealed-test score, and rejects a perfect score that is not backed by a full
 * per-label breakdown on a large enough held-out set.
 *
 * Usage: node scripts/check-adapter-metrics.mjs <metrics.json> [--data-dir eval-data/part2]
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/check-adapter-metrics.mjs <metrics.json> [--data-dir DIR]');
  process.exit(2);
}
const dataDirArg = process.argv.indexOf('--data-dir');
const dataDir = dataDirArg > -1 ? path.resolve(process.argv[dataDirArg + 1]) : path.resolve('eval-data/part2');

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });
const m = JSON.parse(fs.readFileSync(file, 'utf8'));

const REQUIRED = ['intent', 'adapter_format', 'base_model', 'foundation_hash', 'lora_rank', 'lora_alpha',
  'trainable_params', 'total_params', 'epochs', 'learning_rate', 'seed', 'train_rows', 'val_rows',
  'test_rows', 'dataset_sha256', 'val_accuracy', 'test_accuracy', 'adapter_sha256'];
for (const k of REQUIRED) record(m[k] !== undefined && m[k] !== null, `metrics declare ${k}`, String(m[k] ?? 'missing'));

record(m.adapter_format === 'safetensors-lora-delta', 'adapter format is a safetensors LoRA delta', String(m.adapter_format));
record(String(m.foundation_hash || '').length === 64, 'foundation hash is a sha256', String(m.foundation_hash).slice(0, 16));
record(m.lora_rank > 0 && m.lora_alpha > 0, 'LoRA rank and alpha are stated', `r=${m.lora_rank} alpha=${m.lora_alpha}`);

// Parameter count must be plausible for a LoRA: non-zero, and far below the base model.
const tp = Number(m.trainable_params);
const tot = Number(m.total_params);
record(Number.isFinite(tp) && tp > 0, 'trainable parameter count is a positive number', String(m.trainable_params));
record(Number.isFinite(tot) && tot > tp, 'total parameters exceed trainable parameters', `${m.trainable_params} of ${m.total_params}`);
record(Number.isFinite(tp) && Number.isFinite(tot) && tp / tot < 0.05, 'trainable share is consistent with a LoRA', `${(100 * tp / tot).toFixed(3)}%`);

// The digest is recomputed here, so a metrics file cannot be written for a dataset
// that is not the one in the repository.
const intentDir = path.join(dataDir, String(m.intent));
if (fs.existsSync(intentDir)) {
  const h = createHash('sha256');
  for (const split of ['train', 'val', 'test']) {
    const p = path.join(intentDir, `${split}.jsonl`);
    if (fs.existsSync(p)) h.update(fs.readFileSync(p));
  }
  const diskDigest = h.digest('hex');
  record(diskDigest === m.dataset_sha256, 'dataset digest matches the files on disk', `${diskDigest.slice(0, 16)} vs ${String(m.dataset_sha256).slice(0, 16)}`);
  for (const split of ['train', 'val', 'test']) {
    const n = fs.readFileSync(path.join(intentDir, `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).length;
    const claimed = m[`${split}_rows`];
    record(n === claimed, `${split} row count matches the file`, `${claimed} vs ${n}`);
  }
} else {
  record(false, 'the intent dataset exists on disk', intentDir);
}

// A held-out score is required: validation alone is what Part 1 reported.
record(typeof m.test_accuracy === 'number', 'a sealed-test accuracy is reported', String(m.test_accuracy));
record(typeof m.val_accuracy === 'number' && m.val_accuracy <= 1 && m.val_accuracy >= 0, 'validation accuracy is a probability', String(m.val_accuracy));
if (m.test_accuracy === 1 || m.val_accuracy === 1) {
  const perLabel = m.per_label_accuracy && Object.keys(m.per_label_accuracy).length >= 2;
  const bigEnough = Number(m.test_rows) >= 200;
  record(perLabel && bigEnough, 'a perfect score is backed by a per-label breakdown on >=200 held-out rows',
    `per_label=${perLabel} test_rows=${m.test_rows}`);
}
record(Number(m.test_rows) >= 50, 'the test split is large enough to quote', `${m.test_rows} rows`);

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else { failed += 1; console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
}
console.log(`\n${results.length - failed}/${results.length} metrics checks passed`);
process.exit(failed === 0 ? 0 : 1);
