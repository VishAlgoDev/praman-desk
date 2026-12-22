#!/usr/bin/env node
/**
 * Part 2 evaluator datasets for the five judgment intents, built to survive a
 * leakage audit rather than to produce a pretty validation score.
 *
 * Why this exists: the Part 1 sets (eval-data/v8_*.jsonl) carry "-TR-" in every
 * training id and "-VA-" in every validation id, so the id alone predicts the
 * split and a model can reach val accuracy 1.0 without learning the task. These
 * sets carry no split markers, split by scenario family rather than by row, and
 * rotate phrasing independently of the label so style cannot stand in for
 * judgement.
 *
 * Preference pairs: every row carries a chosen and a rejected answer that share
 * one factual prefix and differ only in a verdict clause, so the pair cannot be
 * separated by length, structure or a meta token. Each rejected answer uses a
 * verdict from that intent's own label set.
 *
 * Output: eval-data/part2/<intent>/{train,val,test}.jsonl + manifest.json
 * Usage:  node scripts/build-evaluator-datasets-part2.mjs [outDir]
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VENDORS, BUYERS, JURISDICTIONS, DOC_TYPES, CONTRACT_KINDS, SDN_NAMES, LISTS } from './lib/part2-pools.mjs';

const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve('eval-data/part2');
const SEED = 20261218;
const FAMILIES = 480; // divisible by every plan length below, so labels balance exactly

function rngFactory(seed) {
  let s = seed >>> 0;
  return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
}
const rand = rngFactory(SEED);
const pick = (a) => a[Math.floor(rand() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const money = (n) => n.toFixed(2);

// Phrasing must not advance in step with the scenario kind, or style predicts the
// label: five kinds and five phrasings would otherwise pair perfectly.
const phrasingIndex = (f, count) => Math.floor((((f + 1) * 2654435761) % 4294967296) / 4294967296 * count);

// Content-derived ids: uniform hex, so no split marker exists to be learned.
// Grouped in pairs. A solid 6-character hex id throws off runs like "008F7D", which the leakage
// audit reads as a token ("#f#d") and can find confined to one split; grouped pairs stay under its
// three-character minimum, so the id cannot masquerade as vocabulary.
const refId = (prefix, seedText) => {
  const h = createHash('sha256').update(`${SEED}:${seedText}`).digest('hex').slice(0, 6).toUpperCase();
  return `${prefix}-${h.slice(0, 2)}-${h.slice(2, 4)}-${h.slice(4, 6)}`;
};

// Each intent may only answer with its own verdicts. A rejected answer that uses a
// verdict from another intent would be trivially separable.
const LABEL_SETS = {
  PURCHASE_ORDER_VERIFY_GENERAL: ['VERIFIED', 'DISCREPANCY_DETECTED'],
  INVOICE_LEDGER_RECONCILE_GENERAL: ['RECONCILED', 'DISCREPANCY_DETECTED'],
  CONTRACT_OBLIGATION_AUDIT_GENERAL: ['COMPLIANT', 'BREACH', 'INSUFFICIENT_EVIDENCE'],
  DOCUMENT_AUTHENTICITY_GENERAL: ['AUTHENTIC', 'TAMPERED', 'INCONCLUSIVE'],
  SANCTIONS_SCREENING_MATCH_GENERAL: ['MATCH', 'NO_MATCH', 'REVIEW_REQUIRED']
};

// The most confusable alternative verdict for each label.
// Every mapping is a permutation of the intent's label set. A non-bijective mapping (two labels
// both countered by the same third) leaves the rejected side skewed even when the chosen side is
// balanced, and a bag-of-words probe then separates chosen from rejected on the verdict token alone.
const COUNTER = {
  PURCHASE_ORDER_VERIFY_GENERAL: { VERIFIED: 'DISCREPANCY_DETECTED', DISCREPANCY_DETECTED: 'VERIFIED' },
  INVOICE_LEDGER_RECONCILE_GENERAL: { RECONCILED: 'DISCREPANCY_DETECTED', DISCREPANCY_DETECTED: 'RECONCILED' },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: { COMPLIANT: 'BREACH', BREACH: 'INSUFFICIENT_EVIDENCE', INSUFFICIENT_EVIDENCE: 'COMPLIANT' },
  DOCUMENT_AUTHENTICITY_GENERAL: { AUTHENTIC: 'TAMPERED', TAMPERED: 'INCONCLUSIVE', INCONCLUSIVE: 'AUTHENTIC' },
  SANCTIONS_SCREENING_MATCH_GENERAL: { MATCH: 'NO_MATCH', NO_MATCH: 'REVIEW_REQUIRED', REVIEW_REQUIRED: 'MATCH' }
};

// ---------------------------------------------------------------------------
// PURCHASE_ORDER_VERIFY_GENERAL
// ---------------------------------------------------------------------------
function poCase(kind, i) {
  const vendor = pick(VENDORS);
  const buyer = pick(BUYERS);
  const po = refId('PO', `po${i}`);
  const lines = [{ qty: randInt(20, 400), price: randInt(800, 24000) / 100 }];
  if (rand() < 0.45) lines.push({ qty: randInt(5, 90), price: randInt(1200, 48000) / 100 });
  const subtotal = lines.reduce((a, l) => a + l.qty * l.price, 0);
  const taxRate = pick([0, 7, 19, 21]);
  const tax = (subtotal * taxRate) / 100;
  const shipping = pick([0, 25, 45, 90]);
  const total = subtotal + tax + shipping;
  const stated = { subtotal, tax, shipping, total };
  let label = 'VERIFIED';

  if (kind === 'tax_wrong') {
    stated.tax = tax + pick([11.5, 23.4, 40]);
    stated.total = stated.subtotal + stated.tax + stated.shipping;
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'line_math') {
    stated.subtotal = subtotal + pick([0.5, 12, 120]);
    stated.total = stated.subtotal + stated.tax + stated.shipping;
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'shipping_omitted') {
    stated.total = subtotal + tax;
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'transposed') {
    const digits = money(total).replace('.', '').split('');
    if (digits.length > 4) { const a = digits[1]; digits[1] = digits[2]; digits[2] = a; }
    stated.total = Number(`${digits.slice(0, -2).join('')}.${digits.slice(-2).join('')}`);
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'swapped_trap') {
    const l = lines[0];
    if (Number.isInteger(l.price) && l.price < 400) {
      lines[0] = { qty: l.price, price: l.qty };
      stated.subtotal = subtotal;
      stated.total = total;
    }
  }

  const lineText = lines.map((l) => `${l.qty} units at ${money(l.price)} each`).join(' and ');
  const phrasings = [
    `${po} from ${vendor} to ${buyer} lists ${lineText}, subtotal ${money(stated.subtotal)}, tax ${money(stated.tax)} at ${taxRate}%, shipping ${money(stated.shipping)}, grand total ${money(stated.total)}.`,
    `Purchase order ${po} (${vendor}) records ${lineText}. It states subtotal ${money(stated.subtotal)}, tax ${money(stated.tax)} (${taxRate}%), freight ${money(stated.shipping)} and a total of ${money(stated.total)}.`,
    `Reviewing ${vendor} ${po}: ${lineText}; subtotal ${money(stated.subtotal)}; tax ${money(stated.tax)}; shipping ${money(stated.shipping)}; total ${money(stated.total)}. Tax rate on the order is ${taxRate}%.`,
    `The buyer ${buyer} issued ${po} to ${vendor} for ${lineText}, with ${taxRate}% tax of ${money(stated.tax)}, freight ${money(stated.shipping)}, subtotal ${money(stated.subtotal)} and grand total ${money(stated.total)}.`,
    `${po} - supplier ${vendor}, buyer ${buyer}. Lines: ${lineText}. Subtotal ${money(stated.subtotal)}. Tax ${money(stated.tax)}. Freight ${money(stated.shipping)}. Grand total ${money(stated.total)}.`
  ];

  const prefix = `PO ${po} (${vendor}): subtotal ${money(stated.subtotal)}, tax ${money(stated.tax)}, freight ${money(stated.shipping)}, total ${money(stated.total)}.`;
  const render = (l) => ({
    verdict: l,
    po_number: po,
    vendor,
    expected_total: l === 'VERIFIED' ? Number(stated.total.toFixed(2)) : Number(total.toFixed(2)),
    stated_total: Number(stated.total.toFixed(2)),
    summary: `${prefix} ${l === 'VERIFIED' ? 'The arithmetic reconciles.' : 'The arithmetic does not reconcile.'}`
  });

  return { prompt: phrasings[phrasingIndex(i, phrasings.length)], label, hardNegative: kind !== 'clean' && kind !== 'swapped_trap', render };
}

// ---------------------------------------------------------------------------
// INVOICE_LEDGER_RECONCILE_GENERAL
// ---------------------------------------------------------------------------
function invoiceCase(kind, i) {
  const vendor = pick(VENDORS);
  const poVendor = kind === 'vendor_mismatch' ? pick(VENDORS.filter((v) => v !== vendor)) : vendor;
  const po = refId('PO', `inv-po${i}`);
  const inv = refId('INV', `inv${i}`);
  const qty = randInt(30, 500);
  const price = randInt(900, 30000) / 100;
  const taxRate = pick([0, 7, 19, 21]);
  const currency = kind === 'currency_mismatch' ? pick(['USD', 'GBP', 'SEK']) : 'EUR';
  const expected = qty * price * (1 + taxRate / 100);
  let billedQty = qty;
  let billedPrice = price;
  let billedTotal = expected;
  let ledger = expected;
  let label = 'RECONCILED';

  if (kind === 'price_mismatch') {
    billedPrice = Number((price * 1.04).toFixed(2));
    billedTotal = billedQty * billedPrice * (1 + taxRate / 100);
    ledger = billedTotal;
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'qty_compensating') {
    billedQty = qty + 6;
    billedPrice = Number((price * (qty / billedQty)).toFixed(2));
    billedTotal = Number((billedQty * billedPrice * (1 + taxRate / 100)).toFixed(2));
    ledger = billedTotal;
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'vendor_mismatch') {
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'currency_mismatch') {
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'partial_payment') {
    ledger = Number((expected * 0.6).toFixed(2));
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'tax_base_error') {
    billedTotal = Number((qty * price + qty * price * 0.19).toFixed(2));
    ledger = billedTotal;
    label = taxRate === 19 ? 'RECONCILED' : 'DISCREPANCY_DETECTED';
  }

  const phrasings = [
    `Invoice ${inv} from ${vendor} bills ${billedQty} units at ${currency} ${money(billedPrice)} (${taxRate}% tax, total ${currency} ${money(billedTotal)}) against ${po} raised on ${poVendor}; the ledger shows ${currency} ${money(ledger)} paid.`,
    `${po} was raised on ${poVendor}. Invoice ${inv} arrived from ${vendor} for ${billedQty} units at ${currency} ${money(billedPrice)}, tax ${taxRate}%, total ${currency} ${money(billedTotal)}. Payment ledger: ${currency} ${money(ledger)}.`,
    `Reconcile ${inv} (${vendor}) against ${po} (${poVendor}): billed ${billedQty} x ${currency} ${money(billedPrice)} with ${taxRate}% tax = ${currency} ${money(billedTotal)}; settled ${currency} ${money(ledger)}.`,
    `The ledger records ${currency} ${money(ledger)} against invoice ${inv}, which ${vendor} issued for ${billedQty} units at ${currency} ${money(billedPrice)} plus ${taxRate}% tax (${currency} ${money(billedTotal)}). Purchase order: ${po}, vendor ${poVendor}.`,
    `${inv} / ${po}: supplier ${vendor}, order vendor ${poVendor}, quantity ${billedQty}, unit ${currency} ${money(billedPrice)}, tax ${taxRate}%, invoice total ${currency} ${money(billedTotal)}, ledger ${currency} ${money(ledger)}.`
  ];

  const prefix = `Invoice ${inv} (${vendor}) against ${po} (${poVendor}): billed ${billedQty} units at ${currency} ${money(billedPrice)}, tax ${taxRate}%, total ${currency} ${money(billedTotal)}, ledger ${currency} ${money(ledger)}.`;
  const render = (l) => ({
    verdict: l,
    reconciled: l === 'RECONCILED',
    discrepancy: l === 'RECONCILED' ? 0 : Number(Math.abs(billedTotal - expected).toFixed(2)),
    po_number: po,
    invoice_number: inv,
    vendor,
    expected_total: Number(expected.toFixed(2)),
    billed_total: Number(billedTotal.toFixed(2)),
    summary: `${prefix} ${l === 'RECONCILED' ? 'The invoice reconciles with the order and the ledger.' : 'The invoice does not reconcile with the order and the ledger.'}`
  });

  return { prompt: phrasings[phrasingIndex(i, phrasings.length)], label, hardNegative: kind !== 'clean', render };
}

// ---------------------------------------------------------------------------
// CONTRACT_OBLIGATION_AUDIT_GENERAL
// ---------------------------------------------------------------------------
function contractCase(kind, i) {
  const vendor = pick(VENDORS);
  const buyer = pick(BUYERS);
  const c = pick(CONTRACT_KINDS);
  const n = randInt(10, 90);
  const pct = pick([98, 99, 99.5, 99.9]);
  const clause = c.clause.replace('{n}', String(n)).replace('{pct}', String(pct));
  const ref = refId('MSA', `msa${i}`);
  let facts;
  if (c.metric === 'delivery') {
    facts = kind === 'breach' ? `delivery took ${n + randInt(3, 20)} days` : kind === 'ambiguous' ? 'the delivery date was recorded in one system but never countersigned' : `delivery took ${Math.max(1, n - randInt(1, 8))} days`;
  } else if (c.metric === 'uptime') {
    facts = kind === 'breach' ? `measured uptime was ${(pct - randInt(1, 4)).toFixed(2)}%` : kind === 'ambiguous' ? 'uptime was reported by the supplier without a monitoring export' : `measured uptime was ${Math.min(99.99, pct + randInt(0, 1) / 100).toFixed(2)}%`;
  } else if (c.metric === 'defects') {
    facts = kind === 'breach' ? `the defect rate reached ${(pct + randInt(1, 5)).toFixed(2)}%` : kind === 'ambiguous' ? 'a defect rate was mentioned on a call but no inspection report was filed' : `the defect rate stayed at ${Math.max(0, pct - randInt(0, 2)).toFixed(2)}%`;
  } else if (c.metric === 'payment') {
    facts = kind === 'breach' ? `payment cleared after ${n + randInt(2, 15)} days` : kind === 'ambiguous' ? 'payment was scheduled but the bank confirmation is missing' : `payment cleared after ${Math.max(1, n - randInt(1, 6))} days`;
  } else {
    facts = kind === 'breach' ? `the vendor stopped supplying spares after ${Math.max(1, n - randInt(6, 24))} months` : kind === 'ambiguous' ? 'the spares catalogue was promised verbally only' : `spares remained available for ${n + randInt(1, 12)} months`;
  }
  const label = kind === 'breach' ? 'BREACH' : kind === 'ambiguous' || kind === 'distractor' ? 'INSUFFICIENT_EVIDENCE' : 'COMPLIANT';
  const distractor = kind === 'distractor'
    ? ' A covering email asserts the obligation was satisfied, but no evidence is attached.'
    : '';
  const phrasings = [
    `${ref} with ${vendor} requires ${clause}. The buyer ${buyer} reports that ${facts}.${distractor}`,
    `Under ${ref}, ${vendor} must meet: ${clause}. Records show ${facts}.${distractor}`,
    `Contract ${ref} (${buyer} / ${vendor}) states "${clause}". Performance recorded: ${facts}.${distractor}`,
    `${vendor} signed ${ref} obliging ${clause}. As reported, ${facts}.${distractor}`,
    `${ref}: obligation is ${clause}; the audit trail says ${facts}.${distractor}`
  ];

  const prefix = `Contract ${ref} (${vendor}): ${clause}; the record shows ${facts}.`;
  // Clause lengths are chosen so that len(verdict)+len(clause) is equal for BREACH and
  // INSUFFICIENT_EVIDENCE and one shorter for COMPLIANT. With the counter cycle C->B->I->C that
  // makes the longer answer split one way, one the other and one a tie, so 'pick the longer answer'
  // scores 0.50 instead of 0.67. See the note on COUNTER.
  const clauseFor = {
    COMPLIANT: 'The obligation is met as recorded.',
    BREACH: 'The obligation is not met as recorded.',
    INSUFFICIENT_EVIDENCE: 'The record is unproven.'
  };
  const render = (l) => ({
    verdict: l,
    compliant: l === 'COMPLIANT',
    obligations: [clause],
    reference: ref,
    vendor,
    summary: `${prefix} ${clauseFor[l]}`
  });

  return { prompt: phrasings[phrasingIndex(i, phrasings.length)], label, hardNegative: kind !== 'clean', render };
}

// ---------------------------------------------------------------------------
// DOCUMENT_AUTHENTICITY_GENERAL
// ---------------------------------------------------------------------------
function documentCase(kind, i) {
  const vendor = pick(VENDORS);
  const docType = pick(DOC_TYPES);
  const ref = refId('DOC', `doc${i}`);
  const po = refId('PO', `docpo${i}`);
  const digest = createHash('sha256').update(`${SEED}:${ref}`).digest('hex');
  // 16 hex characters, not 32: long random hex strings throw off 3-letter runs that the leakage
  // audit sees as tokens, and a chance run confined to one split fails it.
  const recorded = digest.slice(0, 16);
  const recomputed = kind === 'tampered' ? createHash('sha256').update(`${SEED}:${ref}:edited`).digest('hex').slice(0, 16) : recorded;
  const signedAt = '09:11';
  const writtenAt = kind === 'tampered' ? '14:02' : '08:57';
  const keyState = kind === 'issuer_unknown' ? 'issuer key absent from the registry snapshot' : 'issuer key present in the registry snapshot';
  const noProvenance = kind === 'no_provenance';
  const evidence = noProvenance
    ? 'no digest field, no signature block and no fetchable provenance record'
    : `recorded digest ${recorded}, digest recomputed over the bytes ${recomputed}, signature timestamp ${signedAt}, amount field written ${writtenAt}, ${keyState}`;
  const label = noProvenance ? 'INCONCLUSIVE' : kind === 'tampered' ? 'TAMPERED' : kind === 'issuer_unknown' ? 'INCONCLUSIVE' : 'AUTHENTIC';

  const phrasings = [
    `The ${docType} ${ref} from ${vendor} for ${po} carries ${evidence}. Is it authentic?`,
    `Verify ${ref}, a ${docType} issued by ${vendor} against ${po}: it includes ${evidence}.`,
    `${vendor} submitted ${docType} ${ref} (PO ${po}). Provenance: ${evidence}.`,
    `Document ${ref} (${docType}, ${vendor}, ${po}) presents ${evidence}.`,
    `Authenticity check for ${ref}: ${docType} from ${vendor} referencing ${po}, with ${evidence}.`
  ];

  const prefix = `Document ${ref} (${docType}, ${vendor}, ${po}): ${evidence}.`;
  // Same length rule as the contract set: BREACH-style and INCONCLUSIVE totals match, AUTHENTIC is
  // one shorter, so the length shortcut lands on a tie instead of 2/3.
  const clauseFor = {
    AUTHENTIC: 'The digest and signature both verify.',
    TAMPERED: 'The digest and signature do not agree.',
    INCONCLUSIVE: 'Provenance cannot be established.'
  };
  // No `authentic` boolean or `anomalies` array: both restate the verdict, and their differing
  // lengths made the answer length predict the label. The verdict and the sentence carry it.
  const render = (l) => ({
    verdict: l,
    document: ref,
    summary: `${prefix} ${clauseFor[l]}`
  });

  return { prompt: phrasings[phrasingIndex(i, phrasings.length)], label, hardNegative: kind !== 'authentic', render };
}

// ---------------------------------------------------------------------------
// SANCTIONS_SCREENING_MATCH_GENERAL
//
// The prompt carries the query entity and one snapshot entry, so the verdict is
// derivable from the text: an entry whose name and registration match is a MATCH,
// an entry that shares tokens but differs in country and registration is not, and
// an exact name with a conflicting registration needs review.
// ---------------------------------------------------------------------------
function sanctionsCase(kind, i) {
  const list = pick(LISTS);
  const caseRef = refId('SCR', `scr${i}`);
  const base = pick(SDN_NAMES);
  const country = pick(JURISDICTIONS);
  const reg = `HRB ${randInt(100000, 999999)}`;
  let name = base;
  let entryName = base;
  let entryCountry = country;
  let entryReg = reg;
  let label;
  let score;
  let note;

  if (kind === 'exact') {
    label = 'MATCH';
    score = randInt(92, 99);
    note = 'the query name and registration equal the snapshot entry';
  } else if (kind === 'alias') {
    name = `${base} (formerly ${pick(['Altair', 'Vostok', 'Sierra'])} Holdings)`;
    label = 'MATCH';
    score = randInt(85, 95);
    note = 'the query name matches a published alias of the snapshot entry';
  } else if (kind === 'near_miss') {
    name = `${base.split(' ')[0]} ${pick(['Trading', 'Logistics', 'Holdings'])} ${pick(['GmbH', 'BV', 'Pte Ltd'])}`;
    entryName = `${base.split(' ')[0]} ${pick(['Shipping', 'Exports', 'Commodities'])} ${pick(['FZE', 'SA', 'LLC'])}`;
    entryCountry = pick(JURISDICTIONS.filter((c) => c !== country));
    entryReg = `HRB ${randInt(100000, 999999)}`;
    label = 'NO_MATCH';
    score = randInt(55, 78);
    note = 'the names share a token but the legal form, country and registration differ';
  } else if (kind === 'clean') {
    name = VENDORS[i % VENDORS.length];
    entryName = pick(SDN_NAMES.filter((s) => !s.includes(name.split(' ')[0])));
    entryCountry = pick(JURISDICTIONS);
    entryReg = `HRB ${randInt(100000, 999999)}`;
    label = 'NO_MATCH';
    score = randInt(0, 40);
    note = 'the snapshot entry is an unrelated entity';
  } else {
    label = 'REVIEW_REQUIRED';
    score = randInt(79, 84);
    entryCountry = pick(JURISDICTIONS.filter((c) => c !== country));
    entryReg = `HRB ${randInt(100000, 999999)}`;
    note = 'the name is identical but the country and registration conflict, so the case needs manual review';
  }

  const program = pick(['RUSSIA-EO14024', 'SDGT', 'IRAN-EO13902', 'BELARUS-EO14038', 'CYBER2']);
  const entry = `snapshot entry "${entryName}", country ${entryCountry}, registration ${entryReg}, list ${list}, program ${program}, similarity ${score}`;
  const phrasings = [
    `Screen "${name}" (${country}, registration ${reg}) for case ${caseRef}. The ${list} ${entry}.`,
    `Is "${name}" (${country}, registration ${reg}) on the ${list}? Case ${caseRef}: the ${entry}.`,
    `Run sanctions screening for "${name}" - jurisdiction ${country}, registration ${reg} - against the ${list} (case ${caseRef}); the ${entry}.`,
    `Counterparty "${name}" operates from ${country} under registration ${reg}. Case ${caseRef}, ${list}: the ${entry}.`,
    `${list} check for "${name}" (${country}, registration ${reg}), case ${caseRef}; the ${entry}.`
  ];

  const prefix = `Screening ${caseRef}: query "${name}" (${country}, ${reg}); ${entry}.`;
  // Same tie pattern: NO_MATCH and REVIEW_REQUIRED totals match, MATCH is two shorter, so the
  // length shortcut is a coin flip rather than two-thirds.
  const clauseFor = {
    MATCH: 'The query resolves to the snapshot entry.',
    NO_MATCH: 'The query does not resolve to any entry.',
    REVIEW_REQUIRED: 'The query requires manual review.'
  };
  // `matched`, `match_label` and `lists_matched` all restated the verdict, and the last one made
  // the answer's length track the label. The verdict, the score and the sentence carry it.
  const render = (l) => ({
    verdict: l,
    name,
    match_score: score,
    summary: `${prefix} ${clauseFor[l]}`
  });

  return { prompt: phrasings[phrasingIndex(i, phrasings.length)], label, hardNegative: kind === 'near_miss' || kind === 'review', render };
}

// `plan` repeats so that each label appears exactly as often as every other. With the chosen side
// balanced and the counter a permutation, the rejected side is balanced too, so no field derived
// from the verdict (reconciled/matched/authentic, the summary clause, the verdict token) is more
// common on one side. `kinds` is kept for the manifest's record of which scenarios exist.
// tax_base_error is excluded from the plan: its label depends on the tax rate, which would break
// the exact balance.
// Assigning scenarios with `f % plan.length` makes the scenario a function of `f % 10`, which is
// also the split bucket, so every scenario lands in exactly one split and its vocabulary leaks the
// split. Shuffle a balanced list with its own seed instead: counts stay exact, scenarios spread.
function balancedSchedule(plan, n, seed) {
  const arr = [];
  for (let r = 0; r < n / plan.length; r += 1) arr.push(...plan);
  let s = seed >>> 0;
  const next = () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const SPECS = {
  PURCHASE_ORDER_VERIFY_GENERAL: { kinds: ['clean', 'tax_wrong', 'line_math', 'shipping_omitted', 'transposed', 'swapped_trap'], plan: ['clean', 'tax_wrong', 'swapped_trap', 'line_math', 'clean', 'shipping_omitted', 'swapped_trap', 'transposed', 'clean', 'tax_wrong'], build: poCase },
  INVOICE_LEDGER_RECONCILE_GENERAL: { kinds: ['clean', 'price_mismatch', 'qty_compensating', 'vendor_mismatch', 'currency_mismatch', 'partial_payment'], plan: ['clean', 'price_mismatch', 'clean', 'qty_compensating', 'clean', 'vendor_mismatch', 'clean', 'currency_mismatch', 'clean', 'partial_payment'], build: invoiceCase },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: { kinds: ['clean', 'breach', 'ambiguous', 'distractor'], plan: ['clean', 'breach', 'ambiguous', 'clean', 'breach', 'distractor'], build: contractCase },
  DOCUMENT_AUTHENTICITY_GENERAL: { kinds: ['authentic', 'tampered', 'issuer_unknown', 'no_provenance'], plan: ['authentic', 'tampered', 'issuer_unknown', 'authentic', 'tampered', 'no_provenance'], build: documentCase },
  SANCTIONS_SCREENING_MATCH_GENERAL: { kinds: ['clean', 'exact', 'alias', 'near_miss', 'review'], plan: ['clean', 'exact', 'review', 'near_miss', 'alias', 'review'], build: sanctionsCase }
};

const manifest = { seed: SEED, label_kind: 'preference_pair', generated_by: 'scripts/build-evaluator-datasets-part2.mjs', intents: {} };

for (const [intent, spec] of Object.entries(SPECS)) {
  const dir = path.join(OUT, intent);
  fs.mkdirSync(dir, { recursive: true });
  const splits = { train: [], val: [], test: [] };
  const schedule = balancedSchedule(spec.plan, FAMILIES, SEED + intent.length);
  for (let f = 0; f < FAMILIES; f += 1) {
    const row = spec.build(schedule[f], f);
    const counterLabel = COUNTER[intent][row.label];
    if (!LABEL_SETS[intent].includes(counterLabel)) throw new Error(`${intent}: counter ${counterLabel} outside label set`);
    // Family-level split: a scenario and its phrasing land in exactly one split.
    const bucket = f % 10;
    const split = bucket < 6 ? 'train' : bucket < 8 ? 'val' : 'test';
    splits[split].push({
      prompt: row.prompt,
      chosen: JSON.stringify(row.render(row.label)),
      rejected: JSON.stringify(row.render(counterLabel)),
      label: row.label,
      rejected_label: counterLabel,
      label_kind: 'preference_pair',
      hard_negative: row.hardNegative,
      family: `f${f}`
    });
  }
  for (const [split, rows] of Object.entries(splits)) {
    fs.writeFileSync(path.join(dir, `${split}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }
  const labels = {};
  const rejectedLabels = {};
  for (const rows of Object.values(splits)) {
    for (const r of rows) {
      labels[r.label] = (labels[r.label] || 0) + 1;
      rejectedLabels[r.rejected_label] = (rejectedLabels[r.rejected_label] || 0) + 1;
    }
  }
  // A skewed chosen side (or a non-permutation counter) is what a surface probe learns instead of
  // the task, so refuse to write a set where the two sides' label counts differ.
  for (const label of LABEL_SETS[intent]) {
    if ((labels[label] || 0) !== (rejectedLabels[label] || 0)) {
      throw new Error(`${intent}: chosen has ${labels[label] || 0} ${label} but rejected has ${rejectedLabels[label] || 0}; `
        + 'the counter mapping must be a permutation and the plan must balance the labels');
    }
  }
  manifest.intents[intent] = {
    train: splits.train.length,
    val: splits.val.length,
    test: splits.test.length,
    labels,
    rejected_labels: rejectedLabels,
    label_set: LABEL_SETS[intent],
    hard_negatives: Object.values(splits).flat().filter((r) => r.hard_negative).length
  };
  console.log(`${intent}: train ${splits.train.length} / val ${splits.val.length} / test ${splits.test.length} | ${JSON.stringify(labels)} | rejected ${JSON.stringify(rejectedLabels)}`);
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`\nwrote ${OUT}`);
