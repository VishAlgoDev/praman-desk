#!/usr/bin/env node
/**
 * v10 Batch-2 truth-grounded preference pairs for CONTRACT_OBLIGATION_AUDIT and DOCUMENT_AUTHENTICITY.
 *
 * Row: {"prompt","truth","chosen","rejected","label_kind":"preference_pair"}.
 * `label_kind` must be "preference_pair": float_runtime/train_adapter.py skips any other kind.
 * The verdict in `truth` is known by construction from the facts written into `prompt`.
 *
 * Shortcut-proofing (checked by float_runtime's dataset gate):
 *  - Every verdict word (MET / NOT MET, Authentic / Tampered, matches / does not match) appears in
 *    `chosen` and `rejected` equally often across rows, so no word predicts the preferred answer.
 *  - `chosen` and `rejected` share one sentence frame; they differ only in the wrong fact or verdict,
 *    so answer length does not predict the label.
 *  - Train and val use disjoint supplier names, lot prefixes and PO numbers.
 *  - Pass and fail rows alternate exactly (50/50) and cycle through JSON, bullet and prose templates.
 *
 * Usage: node eval-data/build-v10-batch2-pairs.mjs [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
fs.mkdirSync(outDir, { recursive: true });

function rngFactory(seed) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const TEMPLATES = ['json', 'bullets', 'prose'];
const addDays = (isoDate, n) => new Date(new Date(`${isoDate}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const hex8 = (r) => Math.floor(r() * 0xffffffff).toString(16).padStart(8, '0');

const SPLIT = {
  train: {
    seed: 20261209, n: 320,
    suppliers: ['Northwind', 'Bluepeak', 'Redfern', 'Harborline', 'Cobalt', 'Ironwood', 'Larkspur', 'Meridian', 'Orchard', 'Quillon'],
    kinds: ['Freight', 'Supplies', 'Components', 'Logistics', 'Textiles', 'Systems', 'Packaging', 'Foods'],
    lot: 'TR', po: 7
  },
  val: {
    seed: 20261210, n: 64,
    suppliers: ['Vantora', 'Sablewood', 'Tidewell', 'Kestrel', 'Auric', 'Dunmore', 'Felton', 'Greyholm'],
    kinds: ['Trading', 'Materials', 'Electronics', 'Distribution', 'Parts', 'Chemicals', 'Apparel', 'Machinery'],
    lot: 'VA', po: 9
  }
};

/* ---------- CONTRACT_OBLIGATION_AUDIT: quantity + deadline obligation ---------- */
function contractRow(r, sp, i) {
  const pass = i % 2 === 0;                       // exact 50/50
  const mode = pass ? 'met' : (i % 4 === 1 ? 'short' : 'late');
  const supplier = `${sp.suppliers[Math.floor(r() * sp.suppliers.length)]} ${sp.kinds[Math.floor(r() * sp.kinds.length)]} Ltd`;
  const units = 50 + Math.floor(r() * 451);       // 50-500
  const due = `2026-${String(1 + Math.floor(r() * 11)).padStart(2, '0')}-${String(1 + Math.floor(r() * 27)).padStart(2, '0')}`;
  const po = `PO-${sp.po}${String(1000 + i * 7 + Math.floor(r() * 5)).padStart(4, '0')}`;
  let delivered; let onDate; let verdict; let wrongDelivered; let wrongDate; let wrongVerdict;
  if (mode === 'met') {
    delivered = units; onDate = addDays(due, -Math.floor(r() * 4)); verdict = 'MET';
    wrongDelivered = units; wrongDate = addDays(due, 2 + Math.floor(r() * 5)); wrongVerdict = 'NOT MET';
  } else if (mode === 'late') {
    delivered = units; onDate = addDays(due, 1 + Math.floor(r() * 30)); verdict = 'NOT MET';
    wrongDelivered = units; wrongDate = addDays(due, -(1 + Math.floor(r() * 3))); wrongVerdict = 'MET';
  } else {
    const s = 1 + Math.floor(r() * Math.max(1, Math.floor(units * 0.4)));
    delivered = units - s; onDate = addDays(due, -Math.floor(r() * 4)); verdict = 'NOT MET';
    wrongDelivered = units; wrongDate = onDate; wrongVerdict = 'MET';
  }
  const frame = (v, d, dt) => `${v}. Record: ${d} of ${units} units delivered on ${dt}, deadline ${due}.`;
  const chosen = frame(verdict, delivered, onDate);
  const rejected = frame(wrongVerdict, wrongDelivered, wrongDate);
  const truth = `${verdict}: ${delivered} of ${units} units delivered on ${onDate} against a ${due} deadline.`;
  const question = 'Is the delivery obligation satisfied? Answer MET or NOT MET and give the reason.';
  const tpl = TEMPLATES[i % 3];
  let body;
  if (tpl === 'json') {
    body = JSON.stringify({ clause: { purchase_order: po, supplier, obligation: `deliver ${units} units`, deadline: due }, delivery_record: { units_delivered: delivered, delivered_on: onDate } }, null, 2);
  } else if (tpl === 'bullets') {
    body = [`Clause (${po}):`, `- Supplier: ${supplier}`, `- Obligation: deliver ${units} units`, `- Deadline: ${due}`, 'Delivery record:', `- Units delivered: ${delivered}`, `- Delivered on: ${onDate}`].join('\n');
  } else {
    body = `Under ${po}, ${supplier} agreed to deliver ${units} units no later than ${due}. The goods receipt shows ${delivered} units delivered on ${onDate}.`;
  }
  return { prompt: `${body}\n\n${question}`, truth, chosen, rejected, label_kind: 'preference_pair', _pass: pass };
}

/* ---------- DOCUMENT_AUTHENTICITY: hash-chain integrity ---------- */
function docRow(r, sp, i) {
  const pass = i % 2 === 0;
  const k = 4 + Math.floor(r() * 3);               // 4-6 events
  const lot = `AG-${sp.lot}-${String(1000 + i * 3 + Math.floor(r() * 3)).padStart(4, '0')}`;
  const hashes = Array.from({ length: k }, () => hex8(r));
  const prevs = [hex8(r), ...hashes.slice(0, k - 1)];
  let e; let badPrev = null;                       // e = 1-based event the claim is about (>= 2)
  if (pass) {
    e = 2 + Math.floor(r() * (k - 1));
  } else {
    const b0 = 1 + Math.floor(r() * (k - 1));      // 0-based index of the broken link
    prevs[b0] = hex8(r);
    badPrev = prevs[b0];
    e = b0 + 1;
  }
  const events = Array.from({ length: k }, (_, n) => ({ event: n + 1, date: addDays('2026-08-10', n * 14), prev_hash: prevs[n], hash: hashes[n] }));
  const sigRoot = hashes[k - 1];
  const tpl = TEMPLATES[i % 3];
  let body;
  if (tpl === 'json') {
    body = JSON.stringify({ record: lot, events, signed_root: sigRoot }, null, 2);
  } else if (tpl === 'bullets') {
    body = [`Record ${lot}, signed root ${sigRoot}:`, ...events.map(x => `- Event ${x.event} (${x.date}): prev_hash ${x.prev_hash}, hash ${x.hash}`)].join('\n');
  } else {
    body = `Record ${lot} has ${k} events. ` + events.map(x => `Event ${x.event} on ${x.date} has prev_hash ${x.prev_hash} and hash ${x.hash}.`).join(' ') + ` The signed root is ${sigRoot}.`;
  }
  const question = 'Is this record authentic and unaltered? Check each prev_hash against the previous hash and the signed root, and say where the chain breaks if it does.';
  const prevHash = prevs[e - 1];
  const prevEventHash = hashes[e - 2];
  // Verdict and link words are equal length ("Verified"/"Tampered", "matches"/"differs"), so length carries no signal.
  // The root clause is omitted: it would otherwise put one wording on the rejected side in every row.
  const frame = (v, link) => `${v}. Event ${e}: prev_hash ${prevHash} ${link} event ${e - 1} hash ${prevEventHash}.`;
  let chosen; let rejected; let truth;
  if (pass) {
    chosen = frame('Verified', 'matches');
    rejected = frame('Tampered', 'differs');
    truth = `VERIFIED: prev_hash of event ${e} matches event ${e - 1}; the chain is intact at this link.`;
  } else {
    chosen = frame('Tampered', 'differs');
    rejected = frame('Verified', 'matches');
    truth = `TAMPERED: the chain breaks at event ${e}, whose prev_hash ${badPrev} does not match event ${e - 1} hash ${prevEventHash}.`;
  }  return { prompt: `${body}\n\n${question}`, truth, chosen, rejected, label_kind: 'preference_pair', _pass: pass };
}

function build(maker, splitName) {
  const sp = SPLIT[splitName];
  const r = rngFactory(sp.seed + maker.name.length);
  const rows = [];
  for (let i = 0; i < sp.n; i++) rows.push(maker(r, sp, i));
  return rows;
}

function validate(name, rows) {
  const tpl = { json: 0, bullets: 0, prose: 0 };
  let pass = 0;
  for (const row of rows) {
    if (!row.prompt || !row.truth || !row.chosen || !row.rejected || row.label_kind !== 'preference_pair') throw new Error(`${name}: malformed row`);
    if (row.chosen === row.rejected) throw new Error(`${name}: identical chosen/rejected`);
    if (row._pass) pass++;
  }
  const seen = new Set();
  for (const row of rows) { if (seen.has(row.prompt)) throw new Error(`${name}: duplicate prompt`); seen.add(row.prompt); }
  for (let i = 0; i < rows.length; i++) tpl[TEMPLATES[i % 3]]++;
  return { name, rows: rows.length, pass, fail: rows.length - pass, pass_pct: +(100 * pass / rows.length).toFixed(1), templates: tpl };
}

const jobs = [['contract_obligation', contractRow], ['document_authenticity', docRow]];
const report = [];
for (const [slug, maker] of jobs) {
  for (const split of ['train', 'val']) {
    const rows = build(maker, split);
    report.push(validate(`${slug}_${split}`, rows));
    fs.writeFileSync(path.join(outDir, `v10_${slug}_${split}.jsonl`), rows.map(({ _pass, ...row }) => JSON.stringify(row)).join('\n') + '\n');
  }
}
for (const slug of ['contract_obligation', 'document_authenticity']) {
  const load = (s) => fs.readFileSync(path.join(outDir, `v10_${slug}_${s}.jsonl`), 'utf8').trim().split('\n').map(JSON.parse);
  const ids = (rows) => new Set(rows.flatMap(row => row.prompt.match(/(?:PO-\d{4}|AG-[A-Z]{2}-\d{4}|[A-Z][a-z]+ [A-Z][a-z]+ Ltd)/g) || []));
  const shared = [...ids(load('train'))].filter(x => ids(load('val')).has(x));
  if (shared.length) throw new Error(`${slug}: train/val share ids ${shared.slice(0, 5).join(', ')}`);
}
console.log(JSON.stringify(report, null, 2));
console.log('OK: rows valid, 50/50 labels, train/val disjoint.');
