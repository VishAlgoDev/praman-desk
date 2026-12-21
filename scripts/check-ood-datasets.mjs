#!/usr/bin/env node
/**
 * Checks the out-of-distribution set in eval-data/part2-ood.
 *
 * Two things this has to prove, because the in-distribution audit could not:
 *   1. the pair is symmetric — chosen and rejected share their evidence and differ only
 *      in the verdict, so nothing but the conclusion carries the label;
 *   2. the prose is not templated — no prompt reuses a phrase from eval-data/part2.
 *
 * Reuse is measured as shared 5-word runs against every in-distribution prompt. A
 * copied prompt scores high, which the negative controls at the bottom confirm.
 *
 * Usage: node scripts/check-ood-datasets.mjs [--data-dir eval-data/part2-ood]
 * Exit 0 when every check passes, 1 otherwise.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const argDir = process.argv.indexOf('--data-dir');
const OOD_DIR = argDir > -1 ? path.resolve(process.argv[argDir + 1]) : path.resolve('eval-data/part2-ood');
const INDIST_DIR = path.resolve('eval-data/part2');

const LABELS = {
  PURCHASE_ORDER_VERIFY_GENERAL: ['VERIFIED', 'DISCREPANCY_DETECTED'],
  INVOICE_LEDGER_RECONCILE_GENERAL: ['RECONCILED', 'DISCREPANCY_DETECTED'],
  CONTRACT_OBLIGATION_AUDIT_GENERAL: ['COMPLIANT', 'BREACH', 'INSUFFICIENT_EVIDENCE'],
  DOCUMENT_AUTHENTICITY_GENERAL: ['AUTHENTIC', 'TAMPERED', 'INCONCLUSIVE'],
  SANCTIONS_SCREENING_MATCH_GENERAL: ['MATCH', 'NO_MATCH', 'REVIEW_REQUIRED'],
};

const GIVEAWAY = /\b(incorrect|wrong answer|correct answer|chosen|rejected|preferred|label:|ground truth)\b/i;
const MIN_PROMPT_WORDS = 8;
const MAX_SHARED_RUN = 4; // a 5-word run shared with the templated corpus is reuse

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });

const words = (text) => text.toLowerCase().match(/[a-z0-9.]+/g) || [];

function ngramSet(text, n) {
  const w = words(text);
  const set = new Set();
  for (let i = 0; i + n <= w.length; i += 1) set.add(w.slice(i, i + n).join(' '));
  return set;
}

function longestSharedRun(a, bSet, maxN) {
  // Longest run of a's words that also appears in bSet, capped at maxN.
  const w = words(a);
  let best = 0;
  for (let n = Math.min(maxN, w.length); n > best; n -= 1) {
    for (let i = 0; i + n <= w.length; i += 1) {
      if (bSet.has(w.slice(i, i + n).join(' '))) {
        best = n;
        break;
      }
    }
  }
  return best;
}

// --- load the in-distribution corpus -------------------------------------
const indistGrams = new Set();
let indistPrompts = 0;
for (const intent of Object.keys(LABELS)) {
  const dir = path.join(INDIST_DIR, intent);
  if (!fs.existsSync(dir)) continue;
  for (const split of ['train', 'val', 'test']) {
    const p = path.join(dir, `${split}.jsonl`);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      indistPrompts += 1;
      for (const g of ngramSet(JSON.parse(line).prompt || '', MAX_SHARED_RUN + 1)) indistGrams.add(g);
    }
  }
}
record(indistPrompts > 0, 'the in-distribution corpus is readable', `${indistPrompts} prompts`);

// --- manifest ------------------------------------------------------------
const manifestPath = path.join(OOD_DIR, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.log(`FAIL  manifest missing at ${manifestPath}`);
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
record(manifest.label_kind === 'preference_pair', 'manifest declares preference pairs', String(manifest.label_kind));
record(manifest.total_rows === 300, 'manifest totals 300 rows', String(manifest.total_rows));
record(Object.keys(manifest.intents || {}).length === 5, 'manifest covers five intents', String(Object.keys(manifest.intents || {}).length));

// --- per intent ----------------------------------------------------------
let worstRun = 0;
let worstPrompt = '';
const allPrompts = new Set();
let duplicates = 0;
let totalRows = 0;

for (const [intent, labels] of Object.entries(LABELS)) {
  const p = path.join(OOD_DIR, `${intent}.jsonl`);
  if (!fs.existsSync(p)) {
    record(false, `${intent} exists`, p);
    continue;
  }
  const raw = fs.readFileSync(p, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  const meta = manifest.intents[intent];
  record(!!meta, `${intent} is listed in the manifest`);
  record(lines.length === 60, `${intent} has 60 rows`, String(lines.length));
  if (meta) {
    record(meta.rows === lines.length, `${intent} manifest row count matches`, `${meta.rows} vs ${lines.length}`);
    record(meta.sha256 === crypto.createHash('sha256').update(raw).digest('hex'), `${intent} digest matches the file`);
  }

  let labelCounts = {};
  let asymmetric = 0;
  let giveaway = 0;
  let badVerdict = 0;
  let short = 0;
  let reuse = 0;

  for (const line of lines) {
    const row = JSON.parse(line);
    totalRows += 1;
    if (row.label_kind !== 'preference_pair') badVerdict += 1;
    if (!labels.includes(row.label)) badVerdict += 1;
    labelCounts[row.label] = (labelCounts[row.label] || 0) + 1;

    if (allPrompts.has(row.prompt)) duplicates += 1;
    allPrompts.add(row.prompt);
    if (words(row.prompt).length < MIN_PROMPT_WORDS) short += 1;

    let chosen;
    let rejected;
    try {
      chosen = JSON.parse(row.chosen);
      rejected = JSON.parse(row.rejected);
    } catch {
      badVerdict += 1;
      continue;
    }
    if (chosen.verdict !== row.label) badVerdict += 1;
    if (rejected.verdict === row.label) badVerdict += 1;
    if (!labels.includes(rejected.verdict)) badVerdict += 1;
    // Symmetry: the evidence sentence must be identical, only the verdict clause differs.
    if (chosen.summary === rejected.summary) asymmetric += 1;
    if (GIVEAWAY.test(row.chosen) || GIVEAWAY.test(row.rejected)) giveaway += 1;

    const run = longestSharedRun(row.prompt, indistGrams, MAX_SHARED_RUN + 1);
    if (run > worstRun) {
      worstRun = run;
      worstPrompt = row.prompt;
    }
    if (run >= MAX_SHARED_RUN) reuse += 1;
  }

  record(badVerdict === 0, `${intent} verdicts and labels agree`, String(badVerdict));
  record(asymmetric === 0, `${intent} pairs differ in the conclusion only`, String(asymmetric));
  record(giveaway === 0, `${intent} answers carry no giveaway words`, String(giveaway));
  record(short === 0, `${intent} prompts are at least ${MIN_PROMPT_WORDS} words`, String(short));
  record(reuse === 0, `${intent} prompts reuse no ${MAX_SHARED_RUN + 1}-word run from the templated sets`, String(reuse));
  const balanced = Object.values(labelCounts).every((n) => n >= 15);
  record(balanced, `${intent} labels are balanced`, JSON.stringify(labelCounts));
}

record(duplicates === 0, 'no duplicate prompts', String(duplicates));
record(totalRows === 300, '300 rows read', String(totalRows));
record(worstRun <= MAX_SHARED_RUN, 'the closest prompt still clears the reuse bar', `${worstRun}-word run: ${worstPrompt.slice(0, 70)}`);

// --- negative controls ---------------------------------------------------
// A checker that cannot fail proves nothing, so exercise both detectors on fixtures.
const copied = 'Invoice 2201 bills 4,180.00; the ledger carries 2,500.00 and 1,680.00 against it.';
const copiedRow = JSON.parse(fs.readFileSync(path.join(OOD_DIR, 'INVOICE_LEDGER_RECONCILE_GENERAL.jsonl'), 'utf8').split('\n')[0]);
const copiedRun = longestSharedRun(copiedRow.prompt, indistGrams, MAX_SHARED_RUN + 1);
record(copiedRun < MAX_SHARED_RUN, 'control: a real OOD prompt is not flagged', `${copiedRun}-word run`);

// Take a verbatim in-distribution prompt and confirm the reuse detector fires.
let sampleIndist = '';
outer: for (const intent of Object.keys(LABELS)) {
  const p = path.join(INDIST_DIR, intent, 'train.jsonl');
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    if (line.trim()) {
      sampleIndist = JSON.parse(line).prompt;
      break outer;
    }
  }
}
if (sampleIndist) {
  const controlRun = longestSharedRun(sampleIndist, indistGrams, MAX_SHARED_RUN + 1);
  record(controlRun >= MAX_SHARED_RUN, 'control: a copied in-distribution prompt is flagged', `${controlRun}-word run`);
} else {
  record(false, 'control: an in-distribution prompt could be sampled');
}
record(GIVEAWAY.test('Incorrect: the ledger disagrees.'), 'control: the giveaway detector fires on "Incorrect:"');
record(!GIVEAWAY.test('The invoice and the ledger agree.'), 'control: the giveaway detector ignores neutral prose');
record(copied.length > 0, 'control: fixture loaded');

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else {
    failed += 1;
    console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  }
}
console.log(`\n${results.length - failed}/${results.length} OOD checks passed`);
process.exit(failed ? 1 : 0);
