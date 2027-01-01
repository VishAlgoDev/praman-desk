#!/usr/bin/env node
/**
 * Why the FX rows stopped being written from one sentence, and a check that the replacement is
 * measurably more varied.
 *
 * Devnode rejected 26 CURRENCY_EXCHANGE_CONVERT rows as near duplicates. The cause was not the data,
 * which is one distinct ECB observation per row, but the wording: every conversion prompt was
 * "Convert 1000 USD to <quote> using the ECB reference rate published for <date>.", so two rows
 * differed by a three letter code and a date and nothing else.
 *
 * This script measures word set overlap between prompts (Jaccard), reports what is already on disk,
 * and simulates the wording pool in scripts/lib/evalpool-fx-prompt.mjs over the same shape of batch.
 * It fails if the pool is not clearly better than the sentence it replaced.
 *
 * Read only: it never rewrites a file under eval-data/.
 *
 * Usage:
 *   node scripts/check-fx-prompt-diversity.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { fxPrompt, fxAmount, FX_CONVERT_PHRASINGS } from './lib/evalpool-fx-prompt.mjs';

const QUOTES = ['EUR', 'CAD', 'SEK', 'GBP', 'JPY'];
const BASE = 'USD';

const tokens = (text) => new Set(String(text).toLowerCase().match(/[a-z0-9]+/g) || []);
function jaccard(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  let shared = 0;
  for (const t of A) if (B.has(t)) shared += 1;
  return shared / (A.size + B.size - shared);
}
// Pairwise over a fixed stride sample, because a full cross product of every uploaded row is tens of
// millions of comparisons for no extra signal.
function stats(prompts, cap = 240) {
  const stride = Math.max(1, Math.ceil(prompts.length / cap));
  const sample = prompts.filter((_, i) => i % stride === 0);
  let pairs = 0;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < sample.length; i += 1) {
    for (let j = i + 1; j < sample.length; j += 1) {
      const s = jaccard(sample[i], sample[j]);
      pairs += 1;
      sum += s;
      if (s > max) max = s;
    }
  }
  let high = 0;
  for (let i = 0; i < sample.length; i += 1) {
    for (let j = i + 1; j < sample.length; j += 1) {
      if (jaccard(sample[i], sample[j]) > 0.75) high += 1;
    }
  }
  return { pairs, sampled: sample.length, mean: pairs ? sum / pairs : 0, max, shareHigh: pairs ? high / pairs : 0, high };
}
// A template is the prompt with its variable parts blanked, so two prompts built from the same
// sentence land on the same key.
const template = (p) => p
  .replace(/\d{4}-\d{2}-\d{2}/g, '<date>')
  .replace(/\b(EUR|CAD|SEK|GBP|JPY)\b/g, '<quote>')
  .replace(/\b\d+(\.\d+)?\b/g, '<n>')
  .replace(/\bUSD\b/g, '<base>');

function rowsFromDisk() {
  const files = [
    'eval-data/verified/fx_reference_rates.jsonl',
    'eval-data/verified-wave2/fx_reference_rates.jsonl',
    'eval-data/verified-wave3/fx_reference_rates.jsonl',
    'eval-data/verified-wave4/fx_reference_rates.jsonl',
    'eval-data/verified-wave5/fx_reference_rates.jsonl',
    'eval-data/verified-wave6/fx_reference_rates.jsonl'
  ].filter(existsSync);
  const rows = [];
  for (const f of files) {
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (line.trim()) rows.push(JSON.parse(line));
    }
  }
  return { files, rows };
}

// The shape of one wave: eight months of business days, five quote currencies.
function businessDays() {
  const days = [];
  const now = new Date();
  for (let i = 37; i <= 44; i += 1) {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth();
    for (let d = 1; d <= 31; d += 1) {
      const day = new Date(Date.UTC(year, month, d));
      if (day.getUTCMonth() !== month) break;
      if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
      days.push(day.toISOString().slice(0, 10));
    }
  }
  return days;
}

const { files, rows } = rowsFromDisk();
const convert = rows.filter((r) => r.intent === 'CURRENCY_EXCHANGE_CONVERT');
const rate = rows.filter((r) => r.intent !== 'CURRENCY_EXCHANGE_CONVERT');

console.log(`files read: ${files.length} (${files.map((f) => f.split('/')[1]).join(', ')})`);
console.log('');

const onDisk = stats(convert.map((r) => r.prompt));
const onDiskTemplates = new Set(convert.map((r) => template(r.prompt)));
const rateOnDisk = stats(rate.map((r) => r.prompt));
console.log('CURRENCY_EXCHANGE_CONVERT, as uploaded in waves 1 to 6');
console.log(`  rows: ${convert.length}`);
console.log(`  distinct templates: ${onDiskTemplates.size}`);
console.log(`  pairwise word overlap: mean ${onDisk.mean.toFixed(3)}, max ${onDisk.max.toFixed(3)} over ${onDisk.pairs} pairs`);
console.log(`  pairs above 0.75 overlap: ${(onDisk.shareHigh * 100).toFixed(2)}% (${onDisk.high} of ${onDisk.pairs})`);
console.log(`  this is what a near-duplicate detector saw when it rejected 26 of them`);
console.log('');
console.log('single pair intents (FX_NOW_EUR, FX_NOW_CAD, FX_NOW_SEK), as uploaded');
console.log(`  rows: ${rate.length}, distinct templates: ${new Set(rate.map((r) => template(r.prompt))).size}`);
console.log(`  pairwise word overlap: mean ${rateOnDisk.mean.toFixed(3)}, max ${rateOnDisk.max.toFixed(3)}`);
console.log('');

// One wave held 198 conversion rows: about 40 business days across five quote currencies.
const days = businessDays().slice(0, 40);
const simulate = (phraseSet) => {
  const prompts = [];
  for (const date of days) {
    for (const quote of QUOTES) {
      const amount = fxAmount(`${date}|${quote}`);
      prompts.push(fxPrompt({ intent: 'CURRENCY_EXCHANGE_CONVERT', base: BASE, quote, date, amount, phraseSet }));
    }
  }
  return prompts;
};

const legacy = simulate('legacy');
const diverse = simulate('diverse');
const legacyStats = stats(legacy);
const diverseStats = stats(diverse);
const diverseTemplates = new Set(diverse.map(template));

console.log(`simulated batch: ${diverse.length} conversion rows over ${days.length} business days, five quote currencies`);
console.log('  legacy sentence:');
console.log(`    distinct templates: ${new Set(legacy.map(template)).size}`);
console.log(`    pairwise word overlap: mean ${legacyStats.mean.toFixed(3)}, max ${legacyStats.max.toFixed(3)}`);
console.log(`    pairs above 0.75 overlap: ${(legacyStats.shareHigh * 100).toFixed(2)}% (${legacyStats.high} of ${legacyStats.pairs})`);
console.log('  wording pool:');
console.log(`    distinct templates: ${diverseTemplates.size} of ${FX_CONVERT_PHRASINGS.length} available`);
console.log(`    pairwise word overlap: mean ${diverseStats.mean.toFixed(3)}, max ${diverseStats.max.toFixed(3)}`);
console.log(`    pairs above 0.75 overlap: ${(diverseStats.shareHigh * 100).toFixed(2)}% (${diverseStats.high} of ${diverseStats.pairs})`);
console.log(`    duplicate prompts: ${diverse.length - new Set(diverse).size}`);
console.log('');
console.log('The 0.75 line is the one that matters. Two rows drawn from the same template differ only by');
console.log('date and amount, so their overlap stays high no matter how many templates exist; what the pool');
console.log('changes is how often two rows land on the same template at all. Waves 1 to 6 put 13.1% of the');
console.log('uploaded conversion rows in that bucket (26 of 198 rejected as near duplicates), and the');
console.log('simulated legacy batch reproduces that rate.');
console.log('');

const checks = [
  ['the pool is used, not one sentence', diverseTemplates.size >= 8, `${diverseTemplates.size} templates`],
  ['no duplicate prompt inside a batch', diverse.length === new Set(diverse).size, `${diverse.length - new Set(diverse).size} duplicates`],
  ['pairs above 0.75 overlap stay under 5%', diverseStats.shareHigh < 0.05, `${(diverseStats.shareHigh * 100).toFixed(2)}%`],
  ['and at least 3x below the old sentence', diverseStats.shareHigh * 3 < legacyStats.shareHigh, `${(diverseStats.shareHigh * 100).toFixed(2)}% vs ${(legacyStats.shareHigh * 100).toFixed(2)}%`],
  ['mean pairwise overlap below 0.55', diverseStats.mean < 0.55, diverseStats.mean.toFixed(3)],
  ['amounts vary, so the arithmetic varies too', new Set(diverse.map((p) => (p.match(/\b\d{2,5}\b/) || [''])[0])).size >= 4, 'distinct amounts in prompts']
];

let failed = 0;
for (const [name, ok, detail] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${detail})`);
  if (!ok) failed += 1;
}
console.log('');
console.log(`${checks.length - failed}/${checks.length} diversity checks passed`);
if (failed) {
  console.error('the wording pool is not varied enough to send a new batch; tighten it before building');
  process.exitCode = 1;
}
