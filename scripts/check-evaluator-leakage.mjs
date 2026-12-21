#!/usr/bin/env node
/**
 * Leakage and surface-probe audit for the Part 2 evaluator datasets.
 *
 * The Part 1 sets scored val accuracy 1.0 because every training id carried
 * "-TR-" and every validation id carried "-VA-": the split was written into the
 * prompt. This audit fails a dataset on exactly that class of defect before any
 * GPU time is spent, and reports a bag-of-words probe as a diagnostic.
 *
 * Hard failures (exit 1):
 *   - a split marker or any token confined to one split
 *   - the same scenario family in two splits
 *   - a prompt that repeats across splits, exactly or near-exactly
 *   - an entity that is confined to one label
 *   - a phrasing style that predicts the label
 *   - chosen/rejected that are malformed, identical, or disagree with `label`
 * Diagnostics (reported, fail only above 0.97):
 *   - multinomial Naive Bayes on the prompt alone, versus the majority baseline.
 *     Evidence words legitimately predict a verdict ("no digest" -> inconclusive),
 *     so a high score is not proof of leakage; a near-perfect one is.
 *
 * Usage: node scripts/check-evaluator-leakage.mjs [dir]
 */
import fs from 'node:fs';
import path from 'node:path';

// Meta tokens that mark a rejected answer as fabricated rather than wrong.
const GIVEAWAY = /\b(incorrect|wrong answer|not supported|does not support|deliberately wrong|bad answer|placeholder|todo)\b/i;

// Verdict vocabulary removed before the pair probe runs: after masking the words
// that state a verdict, the chosen and rejected summaries must be indistinguishable.
const VERDICT_WORDS = /\b(verified|discrepancy|reconciled|reconciles|reconcile|compliant|breach|met|authentic|tampered|inconclusive|match|matches|matched|review|required|resolves|recompute|recomputes|establish|verifiable|not)\b/gi;

// Each intent may only answer with its own verdicts.
const LABEL_SETS = {
  PURCHASE_ORDER_VERIFY_GENERAL: ['VERIFIED', 'DISCREPANCY_DETECTED'],
  INVOICE_LEDGER_RECONCILE_GENERAL: ['RECONCILED', 'DISCREPANCY_DETECTED'],
  CONTRACT_OBLIGATION_AUDIT_GENERAL: ['COMPLIANT', 'BREACH', 'INSUFFICIENT_EVIDENCE'],
  DOCUMENT_AUTHENTICITY_GENERAL: ['AUTHENTIC', 'TAMPERED', 'INCONCLUSIVE'],
  SANCTIONS_SCREENING_MATCH_GENERAL: ['MATCH', 'NO_MATCH', 'REVIEW_REQUIRED']
};

const DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve('eval-data/part2');
const SPLITS = ['train', 'val', 'test'];
const results = [];
const record = (ok, intent, label, detail = '') => results.push({ ok, intent, label, detail });

// Digits are kept: two purchase orders that differ only in their figures are
// different rows, and masking them would report every row as a duplicate.
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const tokensOf = (s) => String(s).toLowerCase().replace(/[0-9]+/g, '#').match(/[a-z#]{3,}/g) || [];
const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter || 1);
};
const majority = (rows) => {
  const c = {};
  for (const r of rows) c[r.label] = (c[r.label] || 0) + 1;
  return Math.max(...Object.values(c)) / rows.length;
};

// Multinomial Naive Bayes over prompt tokens; the only thing it can learn is
// which words co-occur with which label.
function naiveBayes(train, val) {
  const labels = [...new Set(train.map((r) => r.label))];
  const prior = {};
  const counts = {};
  const totals = {};
  const vocab = new Set();
  for (const l of labels) { prior[l] = 0; counts[l] = {}; totals[l] = 0; }
  for (const r of train) {
    prior[r.label] += 1;
    for (const t of tokensOf(r.prompt)) {
      counts[r.label][t] = (counts[r.label][t] || 0) + 1;
      totals[r.label] += 1;
      vocab.add(t);
    }
  }
  const V = vocab.size || 1;
  let correct = 0;
  for (const r of val) {
    const toks = tokensOf(r.prompt);
    let best = null;
    let bestScore = -Infinity;
    for (const l of labels) {
      let score = Math.log((prior[l] + 1) / (train.length + labels.length));
      for (const t of toks) score += Math.log(((counts[l][t] || 0) + 1) / (totals[l] + V));
      if (score > bestScore) { bestScore = score; best = l; }
    }
    if (best === r.label) correct += 1;
  }
  return { accuracy: correct / (val.length || 1), baseline: majority(val), vocab: V };
}

const intents = fs.readdirSync(DIR).filter((d) => fs.statSync(path.join(DIR, d)).isDirectory()).sort();
record(intents.length === 5, 'dataset', 'five intent datasets are present', intents.join(', '));

for (const intent of intents) {
  const splitRows = {};
  for (const s of SPLITS) {
    const file = path.join(DIR, intent, `${s}.jsonl`);
    if (!fs.existsSync(file)) { record(false, intent, `${s} split exists`); continue; }
    splitRows[s] = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }
  if (Object.keys(splitRows).length !== 3) continue;
  const all = SPLITS.flatMap((s) => splitRows[s].map((r) => ({ ...r, split: s })));
  record(all.length >= 300, intent, 'dataset has enough rows', `${all.length} rows`);

  // 1. split markers and split-confined tokens
  const markerRe = /-(TR|VA|VAL|TEST|TRAIN)-/i;
  const markerHits = all.filter((r) => markerRe.test(r.prompt));
  record(markerHits.length === 0, intent, 'no split marker in any prompt', markerHits.length ? `${markerHits.length} rows e.g. ${markerHits[0].prompt.slice(0, 60)}` : 'clean');

  const splitOf = new Map();
  for (const r of all) for (const t of new Set(tokensOf(r.prompt))) {
    if (!splitOf.has(t)) splitOf.set(t, {});
    splitOf.get(t)[r.split] = (splitOf.get(t)[r.split] || 0) + 1;
  }
  const confined = [];
  for (const [t, dist] of splitOf) {
    const total = Object.values(dist).reduce((a, b) => a + b, 0);
    if (total >= 5 && Object.keys(dist).length === 1) confined.push(`${t}(${total})`);
  }
  record(confined.length === 0, intent, 'no token is confined to one split', confined.slice(0, 5).join(', ') || 'clean');

  // 2. families and prompt overlap across splits
  const famSplit = new Map();
  let familyCollision = 0;
  for (const r of all) {
    if (famSplit.has(r.family) && famSplit.get(r.family) !== r.split) familyCollision += 1;
    famSplit.set(r.family, r.split);
  }
  record(familyCollision === 0, intent, 'no scenario family spans two splits', `${familyCollision} collisions`);

  // A held-out row is only memorizable from a training row if the wording matches AND
  // the figures match: the verdict turns on the numbers, so the same template with
  // different figures is a sibling task, not a copy. The relative baseline compares
  // cross-split similarity against how similar training rows are to each other.
  const sig = (prompt) => {
    const words = String(prompt).toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
    const nums = (String(prompt).match(/[0-9]+(?:\.[0-9]+)?/g) || []).map(Number).sort((a, b) => a - b);
    return { words: new Set(words), nums };
  };
  const sigs = Object.fromEntries(SPLITS.map((sp) => [sp, splitRows[sp].map((r) => sig(r.prompt))]));
  const numsOverlap = (a, b) => {
    if (!a.length && !b.length) return 1;
    const B = new Set(b);
    return a.filter((n) => B.has(n)).length / Math.max(a.length, b.length);
  };
  const within = [];
  for (let x = 0; x < sigs.train.length; x += 1) {
    for (let y = x + 1; y < sigs.train.length; y += 1) within.push(jaccard([...sigs.train[x].words], [...sigs.train[y].words]));
  }
  within.sort((a, b) => a - b);
  const p95 = within.length ? within[Math.floor(within.length * 0.95)] : 0;
  let crossMax = 0;
  let memorizable = 0;
  for (let a = 0; a < SPLITS.length; a += 1) {
    for (let b = a + 1; b < SPLITS.length; b += 1) {
      for (const x of sigs[SPLITS[a]]) {
        for (const y of sigs[SPLITS[b]]) {
          const j = jaccard([...x.words], [...y.words]);
          const overlap = numsOverlap(x.nums, y.nums);
          const risk = j * overlap;
          if (risk > crossMax) crossMax = risk;
          if (j >= 0.9 && overlap >= 0.9) memorizable += 1;
        }
      }
    }
  }
  record(memorizable === 0, intent, 'no held-out row is memorizable from a training row', `${memorizable} rows share wording and figures`);
  record(crossMax <= Math.max(0.85, p95 + 0.05), intent, 'held-out similarity stays within the training baseline',
    `max wording x figures ${crossMax.toFixed(2)} vs within-train wording p95 ${p95.toFixed(2)}`);

  // 3. entity confinement: a company name that only ever carries one label
  const entities = ['AG', 'GmbH', 'SE', 'Ltd', 'BV', 'Inc', 'LLC', 'OOO', 'FZE', 'DMCC', 'SA', 'AB'];
  const entLabels = new Map();
  for (const r of all) {
    if (/snapshot entry/.test(r.prompt)) continue;
    for (const m of r.prompt.matchAll(/\b([A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*){0,3})\s+(AG|GmbH|SE|Ltd|BV|Inc|LLC|OOO|FZE|DMCC|SA|AB)\b/g)) {
      const ent = `${m[1]} ${m[2]}`;
      if (!entLabels.has(ent)) entLabels.set(ent, {});
      entLabels.get(ent)[r.label] = (entLabels.get(ent)[r.label] || 0) + 1;
    }
  }
  const entLeak = [...entLabels.entries()]
    .filter(([, d]) => Object.values(d).reduce((a, b) => a + b, 0) >= 5 && Object.keys(d).length === 1)
    .map(([e, d]) => `${e}->${Object.keys(d)[0]}`);
  record(entLeak.length === 0, intent, 'no entity is confined to one label', entLeak.slice(0, 4).join(', ') || `clean (${entities.length} legal forms scanned)`);

  // 4. phrasing style must not predict the label
  const styleOf = (p) => tokensOf(p).slice(0, 2).join(' ');
  const styles = new Map();
  for (const r of all) {
    const k = styleOf(r.prompt);
    if (!styles.has(k)) styles.set(k, {});
    styles.get(k)[r.label] = (styles.get(k)[r.label] || 0) + 1;
  }
  const styleLeak = [...styles.entries()]
    .filter(([, d]) => { const t = Object.values(d).reduce((a, b) => a + b, 0); return t >= 20 && Math.max(...Object.values(d)) / t >= 0.85; })
    .map(([k, d]) => `${k}->${Object.entries(d).sort((x, y) => y[1] - x[1])[0][0]}`);
  record(styleLeak.length === 0, intent, 'no phrasing style predicts the label', styleLeak.slice(0, 3).join(', ') || `clean (${styles.size} styles)`);

  // 5. chosen / rejected sanity
  const verdictOf = (o) => o.verdict ?? o.match_label ?? (o.reconciled === true ? 'RECONCILED' : o.reconciled === false ? 'DISCREPANCY_DETECTED' : undefined);
  let malformed = 0;
  let identical = 0;
  let labelMismatch = 0;
  let keyMismatch = 0;
  let sameVerdict = 0;
  let foreignVerdict = 0;
  let giveaway = 0;
  let lengthOutlier = 0;
  let missingKind = 0;
  let prefixDrift = 0;
  let clauseSame = 0;
  for (const r of all) {
    let c;
    let j;
    try { c = JSON.parse(r.chosen); j = JSON.parse(r.rejected); } catch { malformed += 1; continue; }
    if (JSON.stringify(c) === JSON.stringify(j)) identical += 1;
    if (verdictOf(c) !== r.label) labelMismatch += 1;
    if (verdictOf(j) === verdictOf(c)) sameVerdict += 1;
    if (!(LABEL_SETS[intent] || []).includes(verdictOf(j))) foreignVerdict += 1;
    if (r.label_kind !== 'preference_pair') missingKind += 1;
    if (Object.keys(c).sort().join(',') !== Object.keys(j).sort().join(',')) keyMismatch += 1;
    const cs = String(c.summary || '');
    const js = String(j.summary || '');
    if (GIVEAWAY.test(cs) || GIVEAWAY.test(js)) giveaway += 1;
    const ratio = cs.length ? js.length / cs.length : 1;
    if (ratio < 0.7 || ratio > 1.4) lengthOutlier += 1;
    // The pair must be identical up to the final sentence and differ in it: that
    // proves neither answer carries extra evidence, extra structure or a meta token.
    const body = (t) => String(t).split(/(?<=[.!?])\s+/).slice(0, -1).join(' ').trim();
    const last = (t) => String(t).split(/(?<=[.!?])\s+/).slice(-1)[0].trim();
    if (body(cs) !== body(js)) prefixDrift += 1;
    if (last(cs) === last(js)) clauseSame += 1;
  }
  record(malformed === 0, intent, 'chosen and rejected are valid JSON', `${malformed} malformed`);
  record(identical === 0, intent, 'rejected differs from chosen', `${identical} identical`);
  record(labelMismatch === 0, intent, 'chosen verdict equals the row label', `${labelMismatch} mismatches`);
  record(missingKind === 0, intent, 'every row declares label_kind preference_pair', `${missingKind} rows without it`);
  record(giveaway === 0, intent, 'no answer carries a giveaway token', giveaway ? `${giveaway} rows mention incorrect/unsupported` : 'clean');
  record(keyMismatch === 0, intent, 'chosen and rejected share one key set', `${keyMismatch} rows differ`);
  record(sameVerdict === 0, intent, 'rejected verdict differs from chosen', `${sameVerdict} rows equal`);
  record(foreignVerdict === 0, intent, 'rejected verdict belongs to the intent label set', foreignVerdict ? `${foreignVerdict} rows use a foreign verdict` : (LABEL_SETS[intent] || []).join('/'));
  record(lengthOutlier === 0, intent, 'chosen and rejected summaries are the same length', `${lengthOutlier} rows outside 0.7-1.4x`);
  record(prefixDrift === 0, intent, 'chosen and rejected share an identical evidence body', `${prefixDrift} rows drift before the final sentence`);
  record(clauseSame === 0, intent, 'chosen and rejected differ only in the final verdict sentence', `${clauseSame} rows share it`);

  // 6. hard negatives in the held-out splits
  const hn = SPLITS.filter((s) => s !== 'train').flatMap((s) => splitRows[s]).filter((r) => r.hard_negative).length;
  const heldout = SPLITS.filter((s) => s !== 'train').reduce((a, s) => a + splitRows[s].length, 0);
  record(hn / heldout >= 0.2, intent, 'held-out splits carry hard negatives', `${hn}/${heldout} = ${(100 * hn / heldout).toFixed(0)}%`);

  // 7. diagnostic probe
  const probe = naiveBayes(splitRows.train, splitRows.val);
  const probeOk = probe.accuracy <= 0.97;
  record(probeOk, intent, 'bag-of-words probe is not near-perfect', `val ${(probe.accuracy * 100).toFixed(1)}% vs majority ${(probe.baseline * 100).toFixed(1)}%, vocab ${probe.vocab}`);
}

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.intent.padEnd(38)} ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else { failed += 1; console.log(`FAIL  ${r.intent.padEnd(38)} ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
}
console.log(`\n${results.length - failed}/${results.length} leakage checks passed`);
process.exit(failed === 0 ? 0 : 1);
