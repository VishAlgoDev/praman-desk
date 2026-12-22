#!/usr/bin/env node
/**
 * Shortcut probes for a preference-pair dataset, in the shape the trainer's gate_dataset() uses.
 *
 * gate_dataset() rejects a set when an answer can be told from its counter-answer without reading
 * the prompt. Two of those shortcuts are cheap to compute here:
 *
 *   length_shortcut  "pick the longer answer" / "pick the shorter answer"
 *   surface_probe    a bag-of-words rule over the two answers alone
 *
 * The probe is fitted on four folds of families and scored on the fifth, so a token that only
 * appears in a handful of rows cannot carry the fold it was fitted on. Families, not rows, are
 * the unit: both answers of a pair stay in the same fold.
 *
 * Calibration: on the sets shipped before PR #46 this reports 65.7 / 65.8 / 66.2 length and 66.9
 * surface for DOCUMENT / CONTRACT / SANCTIONS / INVOICE, which is what gate_dataset() reported on
 * the Colab T4. A probe that does not reproduce the reported numbers is not evidence.
 *
 * Usage: node scripts/check-dataset-shortcuts.mjs [dir] [--train-only] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const DIR = path.resolve(args.find((a) => !a.startsWith('--')) || 'eval-data/part2-prose');
const FOLDS = 5;
const CEILING = 0.56;

const tokenize = (text) => (String(text).toLowerCase().match(/[a-z0-9_]+/g) || []);

function readRows(dir, intent) {
  const rows = [];
  for (const split of ['train', 'val', 'test']) {
    const file = path.join(dir, intent, `${split}.jsonl`);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
      rows.push({ ...JSON.parse(line), split });
    }
  }
  return rows;
}

// Fold by family hash, so every row of a family lands in the same fold. Two rows of one family
// share a template; letting them straddle the split would measure memorisation, not shortcuts.
const foldOf = (family) => {
  let h = 0;
  for (const ch of String(family)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % FOLDS;
};

function lengthShortcut(rows) {
  let longer = 0;
  let shorter = 0;
  for (const r of rows) {
    const c = String(r.chosen).length;
    const j = String(r.rejected).length;
    if (c > j) longer += 1;
    else if (j > c) shorter += 1;
  }
  const n = rows.length || 1;
  return { longer: longer / n, shorter: shorter / n, accuracy: Math.max(longer, shorter) / n };
}

// Bag-of-words rule: a token's chosen-rate is estimated on the training folds, and an answer is
// scored by the mean chosen-rate of its distinct tokens. The pair is predicted correctly when the
// chosen answer scores higher.
function surfaceProbe(rows) {
  const counts = new Map();
  const bump = (tok, side) => {
    if (!counts.has(tok)) counts.set(tok, { c: 0, r: 0 });
    counts.get(tok)[side] += 1;
  };
  for (const r of rows) {
    const fold = foldOf(r.family);
    r.__fold = fold;
    for (const t of new Set(tokenize(r.chosen))) bump(`${fold}|${t}`, 'c');
    for (const t of new Set(tokenize(r.rejected))) bump(`${fold}|${t}`, 'r');
  }
  const rate = (fold, tok) => {
    let c = 0;
    let r = 0;
    for (let f = 0; f < FOLDS; f += 1) {
      if (f === fold) continue;
      const e = counts.get(`${f}|${tok}`);
      if (e) { c += e.c; r += e.r; }
    }
    const total = c + r;
    // A token never seen in training is uninformative, not a coin flip that can be exploited.
    return total ? c / total : 0.5;
  };
  const score = (fold, text) => {
    const toks = [...new Set(tokenize(text))];
    if (!toks.length) return 0;
    let s = 0;
    for (const t of toks) s += rate(fold, t) - 0.5;
    return s / toks.length;
  };
  let correct = 0;
  let ties = 0;
  for (const r of rows) {
    const cs = score(r.__fold, r.chosen);
    const rs = score(r.__fold, r.rejected);
    if (Math.abs(cs - rs) < 1e-12) { ties += 1; continue; }
    if (cs > rs) correct += 1;
  }
  const n = rows.length || 1;
  return { accuracy: correct / n, ties };
}

// The same probe read the other way round: how many tokens are lopsided enough to memorise.
function lopsidedTokens(rows) {
  const counts = new Map();
  for (const r of rows) {
    for (const t of new Set(tokenize(r.chosen))) {
      if (!counts.has(t)) counts.set(t, { c: 0, r: 0 });
      counts.get(t).c += 1;
    }
    for (const t of new Set(tokenize(r.rejected))) {
      if (!counts.has(t)) counts.set(t, { c: 0, r: 0 });
      counts.get(t).r += 1;
    }
  }
  const bad = [];
  for (const [t, { c, r }] of counts) {
    const total = c + r;
    if (total >= 20 && Math.max(c, r) / total >= 0.9) bad.push(`${t} ${c}:${r}`);
  }
  return bad;
}

const intents = fs.readdirSync(DIR).filter((d) => fs.statSync(path.join(DIR, d)).isDirectory()).sort();
const report = {};
let failed = 0;

for (const intent of intents) {
  const all = readRows(DIR, intent);
  const train = all.filter((r) => r.split === 'train');
  const rows = flags.has('--train-only') ? train : all;
  if (!rows.length) continue;
  const len = lengthShortcut(rows);
  const surf = surfaceProbe(rows);
  const bad = lopsidedTokens(rows);
  report[intent] = {
    rows: rows.length,
    length_shortcut: Number(len.accuracy.toFixed(4)),
    longer: Number(len.longer.toFixed(4)),
    shorter: Number(len.shorter.toFixed(4)),
    surface_probe: Number(surf.accuracy.toFixed(4)),
    probe_ties: surf.ties,
    lopsided_tokens: bad.length
  };
  const okLen = len.accuracy <= CEILING;
  const okSurf = surf.accuracy <= CEILING;
  if (!okLen || !okSurf) failed += 1;
  if (!flags.has('--json')) {
    console.log(
      `${okLen && okSurf ? 'PASS' : 'FAIL'}  ${intent.padEnd(38)} ` +
      `length ${len.accuracy.toFixed(3)} (longer ${len.longer.toFixed(3)} / shorter ${len.shorter.toFixed(3)})  ` +
      `surface ${surf.accuracy.toFixed(3)}  lopsided ${bad.length}` +
      (bad.length ? `  e.g. ${bad.slice(0, 3).join(', ')}` : '')
    );
  }
}

if (flags.has('--json')) console.log(JSON.stringify(report, null, 2));
else console.log(`\nceiling ${CEILING} | ${Object.keys(report).length - failed}/${Object.keys(report).length} sets clear both shortcuts`);
process.exit(failed === 0 ? 0 : 1);
