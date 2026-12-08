#!/usr/bin/env node
/**
 * v10 Batch-2 truth-grounded pairs for CONTRACT_OBLIGATION_AUDIT and DOCUMENT_AUTHENTICITY.
 *
 * Each row: {"prompt","truth","chosen","rejected","label_kind":"judgment"}.
 * The verdict in `truth` is known by construction from the facts written into `prompt`
 * (quantities, dates, hash links), so no label comes from a model or a keyword.
 *
 * Anti-shortcut design:
 *  - Train and val use disjoint supplier names, lot prefixes and PO numbers.
 *  - Pass and fail rows alternate exactly (50/50) and cycle through JSON, bullet and prose templates.
 *  - `chosen` and `rejected` use the same sentence frame, so surface form does not reveal the label.
 *
 * Usage: node eval-data/build-v10-batch2-pairs.mjs [outDir]
 * Writes eval-data/v10_contract_obligation_{train,val}.jsonl and v10_document_authenticity_{train,val}.jsonl.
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
  let delivered; let onDate; let truth; let chosen; let rejected;
  if (mode === 'met') {
    delivered = units; onDate = addDays(due, -Math.floor(r() * 4));
    truth = `MET: all ${units} units delivered on ${onDate}, on or before the ${due} deadline.`;
    chosen = `Obligation met: ${supplier} delivered all ${units} units on ${onDate}, before the ${due} deadline.`;
    rejected = `Obligation not met: ${supplier} delivered on ${addDays(due, 2 + Math.floor(r() * 5))}, after the ${due} deadline.`;
  } else if (mode === 'late') {
    const k = 1 + Math.floor(r() * 30);
    delivered = units; onDate = addDays(due, k);
    truth = `NOT MET: all ${units} units delivered, but on ${onDate}, ${k} days after the ${due} deadline.`;
    chosen = `Obligation not met: ${supplier} delivered on ${onDate}, ${k} days after the ${due} deadline; the ${units} units were complete but late.`;
    rejected = `Obligation met: all ${units} units were delivered on ${onDate}, within the ${due} deadline.`;
  } else {
    const s = 1 + Math.floor(r() * Math.max(1, Math.floor(units * 0.4)));
    delivered = units - s; onDate = addDays(due, -Math.floor(r() * 4));
    truth = `NOT MET: ${delivered} of ${units} units delivered by ${onDate}; ${s} units short.`;
    chosen = `Obligation not met: ${supplier} delivered ${delivered} of ${units} units by ${onDate}, ${s} units short of the ${units} required.`;
    rejected = `Obligation met: ${supplier} delivered all ${units} units by ${due}.`;
  }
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
  return { prompt: `${body}\n\n${question}`, truth, chosen, rejected, label_kind: 'judgment', _pass: pass };
}

/* ---------- DOCUMENT_AUTHENTICITY: hash-chain integrity ---------- */
function docRow(r, sp, i) {
  const pass = i % 2 === 0;
  const k = 4 + Math.floor(r() * 3);               // 4-6 events
  const lot = `AG-${sp.lot}-${String(1000 + i * 3 + Math.floor(r() * 3)).padStart(4, '0')}`;
  const hashes = Array.from({ length: k }, () => hex8(r));
  const prevs = [hex8(r), ...hashes.slice(0, k - 1)];
  let breakAt = -1; let badPrev = null;
  if (!pass) {
    breakAt = 1 + Math.floor(r() * (k - 1));       // break at event index 1..k-1 (0-based)
    badPrev = hex8(r);
    prevs[breakAt] = badPrev;
  }
  const events = Array.from({ length: k }, (_, n) => ({ event: n + 1, date: addDays('2026-08-10', n * 14), prev_hash: prevs[n], hash: hashes[n] }));
  const sigRoot = hashes[k - 1];
  const tpl = TEMPLATES[i % 3];
  let body;
  if (tpl === 'json') {
    body = JSON.stringify({ record: lot, events, signed_root: sigRoot }, null, 2);
  } else if (tpl === 'bullets') {
    body = [`Record ${lot}, signed root ${sigRoot}:`, ...events.map(e => `- Event ${e.event} (${e.date}): prev_hash ${e.prev_hash}, hash ${e.hash}`)].join('\n');
  } else {
    body = `Record ${lot} has ${k} events. ` + events.map(e => `Event ${e.event} on ${e.date} has prev_hash ${e.prev_hash} and hash ${e.hash}.`).join(' ') + ` The signed root is ${sigRoot}.`;
  }
  const question = 'Is this record authentic and unaltered? Check each prev_hash against the previous hash and the signed root, and say where the chain breaks if it does.';
  let truth; let chosen; let rejected;
  if (pass) {
    truth = `AUTHENTIC: all ${k - 1} links verify and the signed root matches event ${k}.`;
    chosen = `Authentic: each prev_hash matches the previous event's hash across all ${k} events, and the signed root ${sigRoot} matches event ${k}.`;
    rejected = `Tampered: the signed root ${sigRoot} does not match event ${k}, so the record was altered after signing.`;
  } else {
    truth = `TAMPERED: the chain breaks at event ${breakAt + 1}, whose prev_hash ${badPrev} does not match event ${breakAt} hash ${hashes[breakAt - 1]}.`;
    chosen = `Tampered: event ${breakAt + 1} prev_hash ${badPrev} does not match event ${breakAt} hash ${hashes[breakAt - 1]}, so the chain is broken at event ${breakAt + 1}.`;
    rejected = `Authentic: each prev_hash matches the previous event's hash across all ${k} events, so the record is unaltered.`;
  }
  return { prompt: `${body}\n\n${question}`, truth, chosen, rejected, label_kind: 'judgment', _pass: pass };
}

function build(intent, make, splitName) {
  const sp = SPLIT[splitName];
  const r = rngFactory(sp.seed + intent.length);
  const rows = [];
  for (let i = 0; i < sp.n; i++) rows.push(make(r, sp, i));
  return rows;
}

function validate(name, rows) {
  const tpl = { json: 0, bullets: 0, prose: 0 };
  let pass = 0;
  for (const row of rows) {
    if (!row.prompt || !row.truth || !row.chosen || !row.rejected || row.label_kind !== 'judgment') throw new Error(`${name}: malformed row`);
    if (row._pass) pass++;
  }
  const seen = new Set();
  for (const row of rows) { const key = row.prompt; if (seen.has(key)) throw new Error(`${name}: duplicate prompt`); seen.add(key); }
  for (let i = 0; i < rows.length; i++) tpl[TEMPLATES[i % 3]]++;
  return { name, rows: rows.length, pass, fail: rows.length - pass, pass_pct: +(100 * pass / rows.length).toFixed(1), templates: tpl };
}

const jobs = [
  ['contract_obligation', contractRow],
  ['document_authenticity', docRow]
];
const report = [];
for (const [slug, maker] of jobs) {
  for (const split of ['train', 'val']) {
    const rows = build(slug, maker, split);
    report.push(validate(`${slug}_${split}`, rows));
    const file = path.join(outDir, `v10_${slug}_${split}.jsonl`);
    fs.writeFileSync(file, rows.map(({ _pass, ...row }) => JSON.stringify(row)).join('\n') + '\n');
  }
}
// Train/val disjointness: no shared supplier names, lot ids or PO numbers across splits.
for (const slug of ['contract_obligation', 'document_authenticity']) {
  const load = (s) => fs.readFileSync(path.join(outDir, `v10_${slug}_${s}.jsonl`), 'utf8').trim().split('\n').map(JSON.parse);
  const ids = (rows) => new Set(rows.flatMap(row => row.prompt.match(/(?:PO-\d{4}|AG-[A-Z]{2}-\d{4}|[A-Z][a-z]+ [A-Z][a-z]+ Ltd)/g) || []));
  const a = ids(load('train')); const b = ids(load('val'));
  const shared = [...a].filter(x => b.has(x));
  if (shared.length) throw new Error(`${slug}: train/val share ids ${shared.slice(0, 5).join(', ')}`);
}
console.log(JSON.stringify(report, null, 2));
console.log('OK: rows valid, 50/50 labels, train/val disjoint.');
