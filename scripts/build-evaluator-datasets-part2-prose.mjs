#!/usr/bin/env node
/**
 * Part 2 "prose" evaluator datasets: the same five judgment intents as eval-data/part2, written
 * as sentences a person would actually send instead of key/value cards.
 *
 * Why this exists: the A/B run on eval-data/part2-ood showed the card-trained adapters do not
 * carry over to hand-written prose. INVOICE_LEDGER_RECONCILE went 0.7333 base -> 0.5000 tuned
 * (-23.33pp) and CONTRACT_OBLIGATION 0.7167 -> 0.7000, while the two intents whose card prompts
 * already read like sentences (DOCUMENT_AUTHENTICITY, SANCTIONS_SCREENING) improved. The training
 * text, not the labels, is what fails to transfer, so this generator writes the training text in
 * prose: several voices per intent, evidence woven into the sentence, no field lists.
 *
 * eval-data/part2-ood stays sealed and is never read for generation - it is only read here to
 * prove that no generated prompt shares a five-word run with it.
 *
 * Invariants kept from the card generator, because the leakage audit checks them:
 *   - label balance on both sides of the pair, with a counter mapping that is a permutation
 *   - split by scenario family (f % 10), never by row
 *   - voice chosen by hash, independent of the label
 *   - chosen and rejected identical up to the final verdict sentence
 *
 * Output: eval-data/part2-prose/<intent>/{train,val,test}.jsonl + manifest.json
 * Usage:  node scripts/build-evaluator-datasets-part2-prose.mjs [outDir]
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VENDORS, BUYERS, JURISDICTIONS, DOC_TYPES, CONTRACT_KINDS, SDN_NAMES, LISTS, ITEMS } from './lib/part2-pools.mjs';

const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve('eval-data/part2-prose');
const OOD = path.resolve('eval-data/part2-ood');
const SEED = 20261226;
// 1200 families -> 720 train / 240 val / 240 sealed test. 1200 divides by every plan length (12),
// so the labels balance exactly, and 240 held-out rows give a +-3.2pp band at p=0.5.
const FAMILIES = 1200;

function rngFactory(seed) {
  let s = seed >>> 0;
  return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
}
const rand = rngFactory(SEED);
const pick = (a) => a[Math.floor(rand() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const money = (n) => n.toFixed(2);

// Voice and phrasing rotate on a hash of the family index, not on the scenario, so style cannot
// stand in for judgement. (A counter or a modulo would tie style to the split bucket.)
const rotate = (f, count, salt = 0) => {
  const h = createHash('sha256').update(`${SEED}:${salt}:${f}`).digest();
  return h.readUInt32BE(0) % count;
};

const refId = (prefix, seedText) => {
  const h = createHash('sha256').update(`${SEED}:${seedText}`).digest('hex').slice(0, 6).toUpperCase();
  return `${prefix}-${h.slice(0, 2)}-${h.slice(2, 4)}-${h.slice(4, 6)}`;
};

const LABEL_SETS = {
  PURCHASE_ORDER_VERIFY_GENERAL: ['VERIFIED', 'DISCREPANCY_DETECTED'],
  INVOICE_LEDGER_RECONCILE_GENERAL: ['RECONCILED', 'DISCREPANCY_DETECTED'],
  CONTRACT_OBLIGATION_AUDIT_GENERAL: ['COMPLIANT', 'BREACH', 'INSUFFICIENT_EVIDENCE'],
  DOCUMENT_AUTHENTICITY_GENERAL: ['AUTHENTIC', 'TAMPERED', 'INCONCLUSIVE'],
  SANCTIONS_SCREENING_MATCH_GENERAL: ['MATCH', 'NO_MATCH', 'REVIEW_REQUIRED']
};

const COUNTER = {
  PURCHASE_ORDER_VERIFY_GENERAL: { VERIFIED: 'DISCREPANCY_DETECTED', DISCREPANCY_DETECTED: 'VERIFIED' },
  INVOICE_LEDGER_RECONCILE_GENERAL: { RECONCILED: 'DISCREPANCY_DETECTED', DISCREPANCY_DETECTED: 'RECONCILED' },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: { COMPLIANT: 'BREACH', BREACH: 'INSUFFICIENT_EVIDENCE', INSUFFICIENT_EVIDENCE: 'COMPLIANT' },
  DOCUMENT_AUTHENTICITY_GENERAL: { AUTHENTIC: 'TAMPERED', TAMPERED: 'INCONCLUSIVE', INCONCLUSIVE: 'AUTHENTIC' },
  SANCTIONS_SCREENING_MATCH_GENERAL: { MATCH: 'NO_MATCH', NO_MATCH: 'REVIEW_REQUIRED', REVIEW_REQUIRED: 'MATCH' }
};

// ---------------------------------------------------------------------------
// verdict clauses
//
// Each label gets three wordings of clearly different length. A pair takes one per side, chosen so
// that the longer answer alternates between chosen and rejected by family parity. The clause is
// the only part of the two answers that differs, so its length is the only thing a length rule
// can read; alternating it makes that rule a coin flip instead of a 65% tell.
// ---------------------------------------------------------------------------
// Wordings are sized so that a pair stays inside the audit's 0.7-1.4 summary band without any
// correction, because every correction pins a wording to one side of the pair and the bag-of-words
// probe reads that pinning. Spread stays under 30% of the summary the intent produces.
const CLAUSES = {
  DOCUMENT_AUTHENTICITY_GENERAL: {
    AUTHENTIC: [
      'The file is sound as received.',
      'The bytes and the signature agree, so the file stands as received.',
      'Nothing contradicts the document: the payload hashes to the recorded value, the seal opens under the signer key we hold, and the signing moment is inside validity.'
    ],
    TAMPERED: [
      'The file cannot stand as received.',
      'The payload and the recorded fingerprint disagree, so the file cannot stand as received.',
      'The document fails its own checks: the payload hashes to a different value than the one recorded beside it, so what was signed is not what we hold.'
    ],
    INCONCLUSIVE: [
      'The checks settle nothing.',
      'The checks are incomplete, so the file cannot be accepted as received.',
      'Too much is missing to judge: a digest that cannot be compared, or a signer key absent from our registry, leaves the file unproven.'
    ]
  },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: {
    COMPLIANT: [
      'The clause was met.',
      'The observed performance satisfies the clause as written.',
      'The supplier did what the clause required, and the figure falls inside the limit it sets.'
    ],
    BREACH: [
      'The clause was broken.',
      'The observed performance falls outside the clause.',
      'The supplier missed the limit the clause sets by a margin the export confirms, leaving a claim to raise.'
    ],
    INSUFFICIENT_EVIDENCE: [
      'The record is silent.',
      'The record does not settle whether the clause was satisfied.',
      'The claim is asserted, the record behind it was never produced, so the clause stays open.'
    ]
  },
  SANCTIONS_SCREENING_MATCH_GENERAL: {
    MATCH: [
      'Same party.',
      'The identifiers agree, so the query resolves to that entry.',
      'Name, country, registration and date of birth all line up, and the alias on the entry is the one the counterparty trades under, so the query resolves to that party.'
    ],
    NO_MATCH: [
      'Different party.',
      'The identifiers disagree, so the query resolves to no entry.',
      'The entry is a different legal person: the name differs outright, and where it does not, the registration, the date of birth and the country rule it out.'
    ],
    REVIEW_REQUIRED: [
      'Needs a person.',
      'The identifiers partly agree, so the case needs a person.',
      'The name is the same and the identifiers are not, so an analyst must decide whether this is the listed party or a namesake.'
    ]
  },
  INVOICE_LEDGER_RECONCILE_GENERAL: {
    RECONCILED: [
      'The balance clears.',
      'The postings and the invoice agree, so the balance clears.',
      'Every posting on the order adds to the invoiced amount and the vendor matches, so nothing is left open.'
    ],
    DISCREPANCY_DETECTED: [
      'The line stays open.',
      'The postings and the invoice disagree, so it stays open.',
      'The two sides do not meet: the postings add to another figure, or the order was raised on another vendor.'
    ]
  },
  PURCHASE_ORDER_VERIFY_GENERAL: {
    VERIFIED: [
      'The order stands.',
      'The figures add up, so the order stands as written.',
      'Every line multiplies out, the tax matches the rate, and the total is the sum of the parts.'
    ],
    DISCREPANCY_DETECTED: [
      'The order needs a fix.',
      'The figures do not add up, so the order needs a correction.',
      'One part is wrong: the lines, tax, freight or total does not follow from the others.'
    ]
  }
};

// Both wordings are drawn by hash, independently of the label and of each other, so every wording
// appears on both sides of the pair and none is pinned to a column: the clause is the only text
// that differs between the two answers, and a wording that only ever sits on one side is the tell
// the bag-of-words probe reads. Enforcing a length order by searching for a wording instead pins
// wordings to a column and pushes that probe from 0.46 to 0.68, which is worse than the length rule
// it fixes.
//
// The length order then follows from the verdict strings, which is close to a coin flip because the
// labels are balanced on both sides: "MATCH" is five characters and "REVIEW_REQUIRED" is fifteen, so
// the answer with the longer verdict spelling is the longer answer, and that is the chosen answer as
// often as it is the rejected one. Wide spread between the short and long wordings keeps the
// residual verdict-length bias from deciding many pairs.
function pairClauses(intent, chosenLabel, counterLabel, f, renderBoth) {
  const cs = CLAUSES[intent][chosenLabel];
  const rs = CLAUSES[intent][counterLabel];
  // The audit wants the two summaries within 0.7-1.4 of each other. Both wordings are still drawn
  // by hash and only an out-of-band pair is retried, in hash-rotated order, so the ordinary case
  // keeps every wording on both sides of the pair. The band is wide enough that this rarely bites,
  // and it never forces a length order: that is what made the bag-of-words probe jump to 0.68.
  // Two-label intents: both sides take the same wording slot, so the clauses are the same length
  // and the only difference left is the verdict string, which is symmetric when the counter mapping
  // is a swap. Three-label intents: the slots are drawn independently, because a cycle makes two of
  // the three verdict strings the longer one and the slot noise is what dilutes that bias.
  const sameSlot = LABEL_SETS[intent].length === 2;
  const cStart = rotate(f, cs.length, 31);
  const rStart = sameSlot ? cStart % rs.length : rotate(f, rs.length, 32);
  let fallback = null;
  for (let a = 0; a < cs.length; a += 1) {
    const clause = cs[(cStart + a) % cs.length];
    for (let b = 0; b < rs.length; b += 1) {
      const counterClause = rs[(rStart + b) % rs.length];
      const rendered = renderBoth(clause, counterClause);
      // The audit measures the summary, not the whole answer, and the verdict string moves the two
      // by different amounts, so the band has to be checked on the summary itself.
      const ratio = rendered.rejectedObj.summary.length / rendered.chosenObj.summary.length;
      if (ratio >= 0.72 && ratio <= 1.38) return { ...rendered, clause, counterClause };
      if (!fallback) fallback = { ...rendered, clause, counterClause };
    }
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// DOCUMENT_AUTHENTICITY_GENERAL
//
// Three independent checks - digest, signature, signing time - and the verdict is not the first
// keyword in the sentence: a matching digest with an unverifiable issuer is INCONCLUSIVE, and a
// signature that verifies over edited bytes is still TAMPERED.
// ---------------------------------------------------------------------------
const DOC_DIGEST = {
  match: [
    'the checksum we recompute over the payload agrees with the one stored in the envelope',
    'hashing the payload again reproduces the stored checksum exactly',
    'our independent checksum equals the value printed on the document',
    'the byte hash we derive matches the recorded fingerprint'
  ],
  differs: [
    'the checksum we recompute over the payload disagrees with the one stored in the envelope',
    'hashing the payload again produces a different value from the recorded one',
    'our independent checksum differs from the value printed on the document',
    'the byte hash we derive does not equal the recorded fingerprint'
  ],
  absent: [
    'the envelope states no checksum for us to compare',
    'no checksum field appears anywhere on the document',
    'there is no recorded value we could hash against',
    'the payload arrives without any fingerprint attached'
  ]
};
const DOC_SIG = {
  valid: [
    'the seal opens under the signer key held in our registry',
    'the detached signature checks out against the signer public key',
    'verification with the signer key succeeds',
    'the cryptographic seal is intact for the stated signer'
  ],
  invalid: [
    'the seal does not open under the signer key we hold',
    'the detached signature fails when tested with the signer public key',
    'verification with the signer key fails',
    'the cryptographic seal breaks under the stated signer'
  ],
  unknown: [
    'the signer key has no entry in our registry, which leaves the seal untested',
    'we hold no registry record for the signer, so the seal cannot be tested',
    'the signer key is missing from the snapshot we keep',
    'nothing in our registry covers the signer, so the seal stays untested'
  ],
  absent: [
    'the file carries no seal at all',
    'nothing was ever signed',
    'no signature accompanies the payload',
    'the document arrives unsigned'
  ]
};
const DOC_TIME = {
  present: [
    'the signing moment sits inside the validity window of the signer key',
    'the recorded signing moment falls within the key validity period',
    'the signing instant is inside the validity span of the certificate',
    'the moment of signing is within the key validity window'
  ],
  absent: [
    'the document states no signing moment',
    'nothing records when the seal was applied',
    'the signing instant is nowhere recorded',
    'no signing moment appears on the file'
  ]
};
const DOC_SECOND = {
  yes: [
    'A copy the counterparty sent separately carries the same checksum.',
    'The duplicate held by the buyer reproduces the same hash.',
    'An independent copy on file agrees byte for byte.',
    'The carrier copy produces an identical checksum.'
  ],
  no: [
    'No second copy was available to compare.',
    'We could not obtain an independent copy.',
    'Nothing else on file covers the same payload.',
    'There is no counterparty copy to cross-check.'
  ]
};

function documentCase(kind, f) {
  const vendor = pick(VENDORS);
  const buyer = pick(BUYERS);
  const docType = pick(DOC_TYPES);
  const item = pick(ITEMS);
  const ref = refId('DOC', `prose-doc${f}`);
  const po = refId('PO', `prose-docpo${f}`);
  const digest = createHash('sha256').update(`${SEED}:${ref}`).digest('hex').slice(0, 16);

  let digestState;
  let sigState;
  let timeState;
  let label;
  if (kind === 'clean') { digestState = 'match'; sigState = 'valid'; timeState = 'present'; label = 'AUTHENTIC'; }
  else if (kind === 'edited') { digestState = 'differs'; sigState = 'invalid'; timeState = 'present'; label = 'TAMPERED'; }
  else if (kind === 'resigned') { digestState = 'differs'; sigState = 'valid'; timeState = 'present'; label = 'TAMPERED'; }
  else if (kind === 'no_digest') { digestState = 'absent'; sigState = 'valid'; timeState = 'present'; label = 'INCONCLUSIVE'; }
  else if (kind === 'unknown_issuer') { digestState = 'match'; sigState = 'unknown'; timeState = 'present'; label = 'INCONCLUSIVE'; }
  else if (kind === 'unsigned') { digestState = 'match'; sigState = 'absent'; timeState = 'present'; label = 'INCONCLUSIVE'; }
  else { digestState = 'match'; sigState = 'valid'; timeState = 'absent'; label = 'INCONCLUSIVE'; }

  const d = DOC_DIGEST[digestState][rotate(f, DOC_DIGEST[digestState].length, 11)];
  const s = DOC_SIG[sigState][rotate(f, DOC_SIG[sigState].length, 12)];
  const t = DOC_TIME[timeState][rotate(f, DOC_TIME[timeState].length, 13)];
  const second = rand() < 0.5 ? 'yes' : 'no';
  const sec = DOC_SECOND[second][rotate(f, DOC_SECOND[second].length, 14)];

  const head = `${docType} ${ref} for ${item}, issued by ${vendor} to ${buyer} against ${po}`;
  const voices = [
    () => `${head}: ${d}, ${s}, and ${t}. ${sec}`,
    () => `Could you confirm ${head}? ${cap(d)}; ${s}; ${t}. ${sec}`,
    () => `For the file on ${head} - ${d}, ${s}, and ${t}. ${sec}`,
    () => `${cap(vendor)} sent over ${head}. ${cap(d)}, and ${s}. ${cap(t)}. ${sec}`,
    () => `Quick check on ${head}: ${d}. On the signature, ${s}. ${cap(t)}. ${sec}`,
    () => `I went through ${head} this morning. ${cap(d)}, ${s}, ${t}. ${sec}`,
    () => `${buyer} asked us to look at ${head}. ${cap(d)}; ${s}; ${t}. ${sec}`,
    () => `Workpaper entry, ${ref}: ${head}. ${cap(d)}, ${s}, and ${t}. ${sec}`,
    () => `${ref} (${docType}, ${vendor}, ${po}) - ${d}, ${s}, ${t}. ${sec}`,
    () => `Two things came back on ${head}: ${d}, and ${s}. ${cap(t)}. ${sec}`,
    () => `Flagging ${head} for review. ${cap(d)}; ${s}; ${t}. ${sec}`,
    () => `The ${docType} from ${vendor} (${ref}, PO ${po}) - ${d}, ${s}, and ${t}. ${sec}`
  ];

  const prefix = `${head}: ${d}, ${s}, and ${t}.`;
  const render = (l, clause) => ({
    verdict: l,
    document: ref,
    summary: `${prefix} ${clause}`
  });

  return {
    prompt: voices[rotate(f, voices.length, 1)](),
    label,
    hardNegative: kind !== 'clean',
    render,
    facts: { mustContain: [d, s, t, ref], digestState, sigState, timeState }
  };
}

// ---------------------------------------------------------------------------
// CONTRACT_OBLIGATION_AUDIT_GENERAL
// ---------------------------------------------------------------------------
const CONTRACT_METRIC = {
  delivery: {
    clause: (n) => `delivery within ${n} days of order acceptance`,
    ok: (n) => `the goods arrived on day ${Math.max(1, n - randInt(1, 9))}`,
    bad: (n) => `the goods arrived on day ${n + randInt(2, 18)}`,
    gap: (n) => `nobody logged the arrival date, and the carrier trace stops at day ${Math.max(1, n - randInt(10, 30))}`
  },
  uptime: {
    clause: (pct) => `monthly uptime of at least ${pct}%`,
    ok: (pct) => `the monitoring export shows ${Math.min(99.99, pct + randInt(0, 1) / 100).toFixed(2)}%`,
    bad: (pct) => `the monitoring export shows ${(pct - randInt(1, 4)).toFixed(2)}%`,
    gap: (pct) => `the supplier asserts ${pct}% but has not produced the monitoring export`
  },
  defects: {
    clause: (pct) => `a defect rate no higher than ${pct}%`,
    ok: (pct) => `inspection counted ${Math.max(0, pct - randInt(0, 2)).toFixed(2)}%`,
    bad: (pct) => `inspection counted ${(pct + randInt(1, 5)).toFixed(2)}%`,
    gap: (pct) => `defects were discussed on a call, but no inspection report was ever filed`
  },
  payment: {
    clause: (n) => `settlement within ${n} days of invoice receipt`,
    ok: (n) => `the bank statement shows the money on day ${Math.max(1, n - randInt(1, 7))}`,
    bad: (n) => `the bank statement shows the money on day ${n + randInt(2, 16)}`,
    gap: (n) => `a payment was scheduled, and the bank confirmation never arrived`
  },
  spares: {
    clause: (n) => `spare-part support for ${n} months after end of production`,
    ok: (n) => `the spares catalogue is still live at month ${n + randInt(1, 12)}`,
    bad: (n) => `the spares catalogue closed at month ${Math.max(1, n - randInt(6, 20))}`,
    gap: (n) => `the extended spares window was agreed verbally and appears in no schedule`
  },
  notice: {
    clause: (n) => `written notice at least ${n} days before any price change`,
    ok: (n) => `the notice went out ${n + randInt(1, 10)} days ahead`,
    bad: (n) => `the notice went out ${Math.max(1, n - randInt(4, 20))} days ahead`,
    gap: (n) => `the price change was announced on a call, with no written notice on file`
  }
};
const CONTRACT_METRICS = Object.keys(CONTRACT_METRIC);

function contractCase(kind, f) {
  const vendor = pick(VENDORS);
  const buyer = pick(BUYERS);
  const metricName = CONTRACT_METRICS[rotate(f, CONTRACT_METRICS.length, 21)];
  const metric = CONTRACT_METRIC[metricName];
  const n = randInt(12, 90);
  const pct = pick([98, 99, 99.5, 99.9]);
  const clause = metric.clause(metricName === 'uptime' || metricName === 'defects' ? pct : n);
  const ref = refId('MSA', `prose-msa${f}`);

  let fact;
  let label;
  if (kind === 'met') { fact = metric.ok(n); label = 'COMPLIANT'; }
  else if (kind === 'missed') { fact = metric.bad(n); label = 'BREACH'; }
  else { fact = metric.gap(n); label = 'INSUFFICIENT_EVIDENCE'; }

  const claim = kind === 'claim' ? ` ${cap(vendor)} says the obligation was satisfied, and attaches nothing to prove it.` : '';
  const head = `${ref} with ${vendor}`;
  const voices = [
    () => `${head} requires ${clause}, and ${fact}.${claim}`,
    () => `Under ${head}, ${vendor} owes ${buyer} ${clause}. As things stand, ${fact}.${claim}`,
    () => `Section 6 of ${ref} sets ${clause}; ${fact}.${claim}`,
    () => `For ${ref} (${buyer} / ${vendor}) the clause reads: ${clause}. In practice, ${fact}.${claim}`,
    () => `${cap(vendor)} committed to ${clause} in ${ref}. What we can see is that ${fact}.${claim}`,
    () => `Reviewing ${ref}: ${clause}. The record says ${fact}.${claim}`,
    () => `${ref} obliges ${clause}. Evidence in hand: ${fact}.${claim}`,
    () => `One clause of ${head} is worth a look - ${clause} - because ${fact}.${claim}`,
    () => `${buyer} wants ${ref} checked. It requires ${clause}; ${fact}.${claim}`,
    () => `${ref} (${vendor}): ${clause}. Observed: ${fact}.${claim}`,
    () => `The obligation in ${head} is ${clause}. Records show ${fact}.${claim}`,
    () => `Audit note ${ref}: ${clause}, and ${fact}.${claim}`
  ];

  const prefix = `${head} requires ${clause}; the record shows ${fact}, measured over the period the contract names against the clause as written.`;
  const render = (l, verdictClause) => ({
    verdict: l,
    compliant: l === 'COMPLIANT',
    obligations: [clause],
    reference: ref,
    vendor,
    summary: `${prefix} ${verdictClause}`
  });

  return {
    prompt: voices[rotate(f, voices.length, 2)](),
    label,
    hardNegative: kind !== 'met',
    render,
    facts: { mustContain: [clause, fact, ref], clause, fact, kind }
  };
}

// ---------------------------------------------------------------------------
// SANCTIONS_SCREENING_MATCH_GENERAL
//
// MATCH and REVIEW_REQUIRED both carry the identical name, so the name alone cannot decide the
// verdict: the identifiers have to be read.
// ---------------------------------------------------------------------------
function sanctionsCase(kind, f) {
  const list = pick(LISTS);
  const caseRef = refId('SCR', `prose-scr${f}`);
  const base = pick(SDN_NAMES);
  const country = pick(JURISDICTIONS);
  const reg = `HRB ${randInt(100000, 999999)}`;
  const dob = `${randInt(1958, 1994)}-${String(randInt(1, 12)).padStart(2, '0')}-${String(randInt(1, 28)).padStart(2, '0')}`;
  const program = pick(['RUSSIA-EO14024', 'SDGT', 'IRAN-EO13902', 'BELARUS-EO14038', 'CYBER2']);

  let name = base;
  let entryName = base;
  let entryCountry = country;
  let entryReg = reg;
  let entryDob = dob;
  let label;
  let score;
  let idNote;

  if (kind === 'exact') {
    label = 'MATCH'; score = randInt(93, 99);
    idNote = '';
  } else if (kind === 'alias') {
    name = `${base} (also recorded as ${pick(['Altair', 'Vostok', 'Sierra', 'Kestrel'])} Holdings)`;
    label = 'MATCH'; score = randInt(86, 95);
    idNote = '';
  } else if (kind === 'unrelated') {
    name = pick(SDN_NAMES.filter((s) => s !== base));
    entryCountry = pick(JURISDICTIONS);
    entryReg = `HRB ${randInt(100000, 999999)}`;
    entryDob = `${randInt(1958, 1994)}-${String(randInt(1, 12)).padStart(2, '0')}-${String(randInt(1, 28)).padStart(2, '0')}`;
    label = 'NO_MATCH'; score = randInt(0, 38);
    idNote = '';
  } else if (kind === 'conflict') {
    label = 'REVIEW_REQUIRED'; score = randInt(79, 85);
    entryCountry = pick(JURISDICTIONS.filter((c) => c !== country));
    entryReg = `HRB ${randInt(100000, 999999)}`;
    idNote = '';
  } else {
    label = 'REVIEW_REQUIRED'; score = randInt(79, 85);
    entryDob = `${randInt(1958, 1994)}-${String(randInt(1, 12)).padStart(2, '0')}-${String(randInt(1, 28)).padStart(2, '0')}`;
    entryReg = `HRB ${randInt(100000, 999999)}`;
    idNote = '';
  }

  const entry = `entry "${entryName}" on ${list} under ${program}, country ${entryCountry}, registration ${entryReg}, date of birth ${entryDob}, score ${score}`;
  const query = `"${name}" (${country}, registration ${reg}, born ${dob})`;
  const voices = [
    () => `Screening ${caseRef}: ${query} against the ${list}. The ${entry}.`,
    () => `Is ${query} on any list? The ${entry}.`,
    () => `Run a check on ${query} for ${caseRef}. Against the ${list} the ${entry}.`,
    () => `${cap(name)} operates from ${country} under registration ${reg} (born ${dob}). For ${caseRef} the ${entry}.`,
    () => `Case ${caseRef} needs a ${list} pass over ${query}. Best hit is the ${entry}.`,
    () => `Counterparty ${query} - ${list} result: the ${entry}.`,
    () => `Compliance asked whether ${query} appears on the ${list}. The closest record is the ${entry}.`,
    () => `${list} lookup for ${query}: the ${entry}.`,
    () => `We are onboarding ${query}. The ${list} holds the ${entry}.`,
    () => `For ${caseRef}, ${query} was run against the ${list}. Result: the ${entry}.`,
    () => `Screening note ${caseRef} - ${query}. The ${entry}.`,
    () => `${list} search, case ${caseRef}: query ${query} returned the ${entry}.`
  ];

  const prefix = `Screening ${caseRef}: ${query} against the ${list}; the ${entry}.`;
  const render = (l, clause) => ({
    verdict: l,
    name,
    match_score: score,
    summary: `${prefix} ${clause}`
  });

  return {
    prompt: voices[rotate(f, voices.length, 3)](),
    label,
    hardNegative: kind !== 'unrelated',
    render,
    facts: { mustContain: [name, entryName], name, entryName, country, reg, dob, entryCountry, entryReg, entryDob }
  };
}

// ---------------------------------------------------------------------------
// INVOICE_LEDGER_RECONCILE_GENERAL
// ---------------------------------------------------------------------------
function invoiceCase(kind, f) {
  const vendor = pick(VENDORS);
  const poVendor = kind === 'wrong_vendor' ? pick(VENDORS.filter((v) => v !== vendor)) : vendor;
  const po = refId('PO', `prose-invpo${f}`);
  const inv = refId('INV', `prose-inv${f}`);
  const qty = randInt(30, 480);
  const price = randInt(900, 29000) / 100;
  const currency = 'EUR';
  const invoiceTotal = Number((qty * price).toFixed(2));
  const postings = [];
  let label;

  if (kind === 'exact') {
    postings.push(invoiceTotal);
    label = 'RECONCILED';
  } else if (kind === 'split') {
    const a = Number((invoiceTotal * 0.4).toFixed(2));
    postings.push(a, Number((invoiceTotal - a).toFixed(2)));
    label = 'RECONCILED';
  } else if (kind === 'short_pay') {
    postings.push(Number((invoiceTotal * 0.93).toFixed(2)));
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'duplicate') {
    postings.push(invoiceTotal, invoiceTotal);
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'wrong_vendor') {
    postings.push(invoiceTotal);
    label = 'DISCREPANCY_DETECTED';
  } else {
    // over_pay: an unmatched credit sits on the order, so the postings exceed the invoice.
    postings.push(invoiceTotal, pick([250, 480, 1250]));
    label = 'DISCREPANCY_DETECTED';
  }

  const postingText = postings.length === 1
    ? `${currency} ${money(postings[0])}`
    : postings.map((p) => `${currency} ${money(p)}`).join(' and ');
  const postingSum = Number(postings.reduce((a, b) => a + b, 0).toFixed(2));
  const head = `invoice ${inv} from ${vendor}`;
  // Every voice names the invoice vendor and the vendor on the order: a wrong-vendor row is only
  // answerable if both appear, and three of the earlier voices dropped the second one.
  const voices = [
    () => `${cap(head)} bills ${qty} units at ${currency} ${money(price)}, so ${currency} ${money(invoiceTotal)}. The ledger shows ${postingText} against ${po}, which ${poVendor} raised.`,
    () => `${po} came from ${poVendor}. ${cap(vendor)} then invoiced ${qty} units at ${currency} ${money(price)} on ${inv}, ${currency} ${money(invoiceTotal)} in all. Payments recorded: ${postingText}.`,
    () => `Reconciling ${inv} (from ${vendor}) to ${po} (raised on ${poVendor}): ${qty} x ${currency} ${money(price)} = ${currency} ${money(invoiceTotal)}, and the ledger holds ${postingText}.`,
    () => `Against ${po} (${poVendor}), the ledger carries ${postingText}. ${cap(vendor)} issued ${inv} for ${qty} units at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}.`,
    () => `${inv} arrived from ${vendor} for ${qty} units at ${currency} ${money(price)} (${currency} ${money(invoiceTotal)}). Postings on ${po}, raised on ${poVendor}: ${postingText}.`,
    () => `Finance posted ${postingText} to ${po}, raised on ${poVendor}. The matching invoice is ${inv} from ${vendor}, ${qty} units at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}.`,
    () => `Please tie ${inv} out. ${cap(vendor)} billed ${qty} units at ${currency} ${money(price)}, total ${currency} ${money(invoiceTotal)}; ${po} belongs to ${poVendor} and the ledger side is ${postingText}.`,
    () => `${vendor} / ${inv}: ${qty} units at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}. Order ${po} belongs to ${poVendor}. Posted to the ledger: ${postingText}.`,
    () => `The ledger entry against ${po} (${poVendor}) is ${postingText}. On the invoice side, ${vendor} charged ${qty} units at ${currency} ${money(price)} on ${inv}, ${currency} ${money(invoiceTotal)}.`,
    () => `Two records to compare for ${inv}: ${vendor} billed ${qty} units at ${currency} ${money(price)} (${currency} ${money(invoiceTotal)}), and ${poVendor} is the vendor on ${po}, where the ledger shows ${postingText}.`,
    () => `Month-end check on ${inv}: ${qty} units from ${vendor} at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}, against ${postingText} booked to ${po} (${poVendor}).`,
    () => `${cap(poVendor)} raised ${po}; ${vendor} invoiced ${inv} for ${qty} units at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}. Ledger: ${postingText}.`
  ];

  const prefix = `${head} bills ${qty} units at ${currency} ${money(price)}, ${currency} ${money(invoiceTotal)}; ${po} was raised on ${poVendor} and the ledger holds ${postingText}.`;
  // discrepancy and billed_total are facts read off the record, identical in both answers of the
  // pair. Deriving them from the verdict instead made every counter-answer to a reconciled row say
  // DISCREPANCY_DETECTED next to "discrepancy": 0, which is a self-refuting answer and a tell.
  const render = (l, clause) => ({
    verdict: l,
    reconciled: l === 'RECONCILED',
    discrepancy: Number((postingSum - invoiceTotal).toFixed(2)),
    po_number: po,
    invoice_number: inv,
    vendor,
    expected_total: invoiceTotal,
    billed_total: postingSum,
    summary: `${prefix} ${clause}`
  });

  return {
    prompt: voices[rotate(f, voices.length, 4)](),
    label,
    hardNegative: kind !== 'exact',
    render,
    facts: { mustContain: [vendor, poVendor, money(invoiceTotal), postingText], vendor, poVendor, invoiceTotal, postings, postingSum }
  };
}

// ---------------------------------------------------------------------------
// PURCHASE_ORDER_VERIFY_GENERAL
// ---------------------------------------------------------------------------
function poCase(kind, f) {
  const vendor = pick(VENDORS);
  const buyer = pick(BUYERS);
  const po = refId('PO', `prose-po${f}`);
  const lines = [{ qty: randInt(20, 380), price: randInt(800, 23000) / 100 }];
  if (rand() < 0.45) lines.push({ qty: randInt(5, 85), price: randInt(1200, 46000) / 100 });
  const subtotal = Number(lines.reduce((a, l) => a + l.qty * l.price, 0).toFixed(2));
  const taxRate = pick([0, 7, 19, 21]);
  const tax = Number(((subtotal * taxRate) / 100).toFixed(2));
  let freight = pick([0, 25, 45, 90]);
  // A freight-omitted row with zero freight is arithmetically identical to a clean one, so the
  // label would claim a discrepancy the text does not show.
  if (kind === 'freight' && freight === 0) freight = pick([25, 45, 90]);
  const total = Number((subtotal + tax + freight).toFixed(2));
  const stated = { subtotal, tax, freight, total };
  let label = 'VERIFIED';

  if (kind === 'tax') {
    stated.tax = Number((tax + pick([11.5, 23.4, 40])).toFixed(2));
    stated.total = Number((stated.subtotal + stated.tax + stated.freight).toFixed(2));
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'freight') {
    stated.total = Number((subtotal + tax).toFixed(2));
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'line') {
    stated.subtotal = Number((subtotal + pick([0.5, 12, 120])).toFixed(2));
    stated.total = Number((stated.subtotal + stated.tax + stated.freight).toFixed(2));
    label = 'DISCREPANCY_DETECTED';
  } else if (kind === 'transposed') {
    const digits = money(total).replace('.', '').split('');
    if (digits.length > 4) { const a = digits[1]; digits[1] = digits[2]; digits[2] = a; }
    stated.total = Number(`${digits.slice(0, -2).join('')}.${digits.slice(-2).join('')}`);
    // A transposition of repeated digits leaves the number unchanged; nudge it so the stated
    // total really is wrong and the rejected verdict is not a lie.
    if (stated.total === total) stated.total = Number((total + 0.01).toFixed(2));
    label = 'DISCREPANCY_DETECTED';
  }

  const lineText = lines.map((l) => `${l.qty} at ${money(l.price)}`).join(' plus ');
  const head = `${po} from ${vendor} to ${buyer}`;
  const voices = [
    () => `${cap(head)} lists ${lineText}, giving ${money(stated.subtotal)} before tax. Tax at ${taxRate}% is ${money(stated.tax)}, freight ${money(stated.freight)}, and the order closes at ${money(stated.total)}.`,
    () => `${vendor} issued ${po} to ${buyer} for ${lineText}. The order states ${money(stated.subtotal)} subtotal, ${money(stated.tax)} tax at ${taxRate}%, ${money(stated.freight)} freight, ${money(stated.total)} total.`,
    () => `On ${po} (${vendor} / ${buyer}) the lines read ${lineText}. Subtotal ${money(stated.subtotal)}, tax ${money(stated.tax)} at ${taxRate}%, freight ${money(stated.freight)}, grand total ${money(stated.total)}.`,
    () => `Checking the arithmetic on ${po}: ${lineText}. That should make ${money(stated.subtotal)}, plus ${money(stated.tax)} tax at ${taxRate}% and ${money(stated.freight)} freight, so ${money(stated.total)}.`,
    () => `${buyer} placed ${po} with ${vendor} for ${lineText}, taxed at ${taxRate}% (${money(stated.tax)}) with ${money(stated.freight)} freight on top of a ${money(stated.subtotal)} subtotal - ${money(stated.total)} in total.`,
    () => `${po}, raised by ${buyer} on ${vendor}: ${lineText}; subtotal ${money(stated.subtotal)}; tax ${money(stated.tax)}; freight ${money(stated.freight)}; total ${money(stated.total)}.`,
    () => `Please verify ${po}. ${cap(vendor)} quoted ${lineText}, ${money(stated.subtotal)} before tax, ${money(stated.tax)} at ${taxRate}%, ${money(stated.freight)} freight, ${money(stated.total)} payable by ${buyer}.`,
    () => `Order ${po} (${buyer} -> ${vendor}) carries ${lineText}. It totals ${money(stated.total)} after ${money(stated.tax)} tax at ${taxRate}% and ${money(stated.freight)} freight, on a ${money(stated.subtotal)} subtotal.`,
    () => `For ${po}, ${vendor} billed ${lineText}. Subtotal comes to ${money(stated.subtotal)}; with ${taxRate}% tax (${money(stated.tax)}) and ${money(stated.freight)} freight the order should read ${money(stated.total)}.`,
    () => `${po} - ${vendor} supplying ${buyer} with ${lineText}. Tax ${money(stated.tax)} at ${taxRate}%, freight ${money(stated.freight)}, subtotal ${money(stated.subtotal)}, grand total ${money(stated.total)}.`,
    () => `Accounts want ${po} tied out: ${lineText}, ${money(stated.subtotal)} subtotal, ${money(stated.tax)} tax at ${taxRate}%, ${money(stated.freight)} freight, ${money(stated.total)} total.`,
    () => `The order ${po} between ${buyer} and ${vendor} covers ${lineText}. Stated: ${money(stated.subtotal)} subtotal, ${money(stated.tax)} tax (${taxRate}%), ${money(stated.freight)} freight, ${money(stated.total)} total.`
  ];

  const prefix = `${head}: ${lineText}, subtotal ${money(stated.subtotal)}, tax ${money(stated.tax)} at ${taxRate}%, freight ${money(stated.freight)}, and the order closes at ${money(stated.total)} before anything else is applied.`;
  // expected_total is the arithmetic result and stated_total is what the order prints: both are
  // facts about the record, so neither may move with the verdict.
  const render = (l, clause) => ({
    verdict: l,
    po_number: po,
    vendor,
    expected_total: total,
    stated_total: stated.total,
    summary: `${prefix} ${clause}`
  });

  return {
    prompt: voices[rotate(f, voices.length, 5)](),
    label,
    hardNegative: kind !== 'clean',
    render,
    facts: {
      mustContain: [po, money(stated.subtotal), money(stated.tax), money(stated.freight), money(stated.total)],
      lines, subtotal, tax, freight, stated
    }
  };
}

const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

// Label-balanced, scenario-shuffled schedule: counts stay exact, scenarios spread across splits.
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
  DOCUMENT_AUTHENTICITY_GENERAL: {
    plan: ['clean', 'edited', 'no_digest', 'clean', 'resigned', 'unknown_issuer', 'clean', 'edited', 'unsigned', 'clean', 'stale_ts', 'resigned'],
    build: documentCase
  },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: {
    plan: ['met', 'missed', 'no_evidence', 'met', 'claim', 'missed', 'met', 'no_evidence', 'missed', 'met', 'missed', 'no_evidence'],
    build: contractCase
  },
  SANCTIONS_SCREENING_MATCH_GENERAL: {
    // MATCH 4 (exact 2, alias 2), NO_MATCH 4 (unrelated), REVIEW_REQUIRED 4 (conflict 2, namesake 2).
    plan: ['exact', 'unrelated', 'conflict', 'alias', 'namesake', 'unrelated', 'exact', 'alias', 'conflict', 'namesake', 'unrelated', 'unrelated'],
    build: sanctionsCase
  },
  INVOICE_LEDGER_RECONCILE_GENERAL: {
    plan: ['exact', 'short_pay', 'split', 'duplicate', 'exact', 'wrong_vendor', 'split', 'short_pay', 'exact', 'over_pay', 'split', 'duplicate'],
    build: invoiceCase
  },
  PURCHASE_ORDER_VERIFY_GENERAL: {
    plan: ['clean', 'tax', 'clean', 'freight', 'clean', 'line', 'clean', 'transposed', 'clean', 'tax', 'clean', 'line'],
    build: poCase
  }
};

// ---------------------------------------------------------------------------
// five-word overlap against the sealed OOD benchmark
// ---------------------------------------------------------------------------
const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const fiveGrams = (s) => {
  const w = words(s);
  const out = new Set();
  for (let i = 0; i + 5 <= w.length; i += 1) out.add(w.slice(i, i + 5).join(' '));
  return out;
};

function oodGrams() {
  const grams = new Map();
  if (!fs.existsSync(OOD)) return grams;
  for (const file of fs.readdirSync(OOD).filter((f) => f.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(path.join(OOD, file), 'utf8').split('\n').filter(Boolean)) {
      const row = JSON.parse(line);
      for (const g of fiveGrams(row.prompt)) grams.set(g, `${file}: ${String(row.prompt).slice(0, 70)}`);
    }
  }
  return grams;
}
const OOD_GRAMS = oodGrams();

// ---------------------------------------------------------------------------
// per-row derivability check
//
// The audit proves a set is not leaky; it cannot prove a label is right. These restate each
// intent's rule from the raw facts and fail the build when a scenario and its label disagree,
// and when the prompt leaves out a fact the rule needs. A row whose verdict cannot be read off
// the text teaches the adapter nothing, and a row labelled the wrong way teaches it the error.
// ---------------------------------------------------------------------------
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

function deriveLabel(intent, facts) {
  if (intent === 'DOCUMENT_AUTHENTICITY_GENERAL') {
    if (facts.digestState === 'differs') return 'TAMPERED';
    if (facts.digestState === 'match' && facts.sigState === 'valid' && facts.timeState === 'present') return 'AUTHENTIC';
    return 'INCONCLUSIVE';
  }
  if (intent === 'CONTRACT_OBLIGATION_AUDIT_GENERAL') {
    return facts.kind === 'met' ? 'COMPLIANT' : facts.kind === 'missed' ? 'BREACH' : 'INSUFFICIENT_EVIDENCE';
  }
  if (intent === 'SANCTIONS_SCREENING_MATCH_GENERAL') {
    const alias = facts.name === facts.entryName || facts.name.startsWith(`${facts.entryName} (`);
    if (!alias) return 'NO_MATCH';
    const idsAgree = facts.reg === facts.entryReg && facts.dob === facts.entryDob && facts.country === facts.entryCountry;
    return idsAgree ? 'MATCH' : 'REVIEW_REQUIRED';
  }
  if (intent === 'INVOICE_LEDGER_RECONCILE_GENERAL') {
    const sameVendor = facts.vendor === facts.poVendor;
    const sumsAgree = near(facts.postingSum, facts.invoiceTotal);
    return sameVendor && sumsAgree ? 'RECONCILED' : 'DISCREPANCY_DETECTED';
  }
  if (intent === 'PURCHASE_ORDER_VERIFY_GENERAL') {
    const lineSum = facts.lines.reduce((a, l) => a + l.qty * l.price, 0);
    const subtotalOk = near(facts.stated.subtotal, lineSum);
    const totalOk = near(facts.stated.total, facts.stated.subtotal + facts.stated.tax + facts.stated.freight);
    const taxOk = near(facts.stated.tax, facts.tax);
    const freightOk = near(facts.stated.freight, facts.freight);
    return subtotalOk && totalOk && taxOk && freightOk ? 'VERIFIED' : 'DISCREPANCY_DETECTED';
  }
  throw new Error(`no derivability rule for ${intent}`);
}

function verifyRow(intent, row) {
  const derived = deriveLabel(intent, row.facts);
  if (derived !== row.label) {
    throw new Error(`${intent}: derived ${derived} but the row is labelled ${row.label}\n  ${row.prompt}`);
  }
  const haystack = row.prompt.toLowerCase();
  for (const fragment of row.facts.mustContain || []) {
    if (!haystack.includes(String(fragment).toLowerCase())) {
      throw new Error(`${intent}: the prompt omits "${fragment}", so the verdict is not derivable\n  ${row.prompt}`);
    }
  }
}

const manifest = {
  seed: SEED,
  label_kind: 'preference_pair',
  generated_by: 'scripts/build-evaluator-datasets-part2-prose.mjs',
  style: 'natural_prose',
  ood_reference: 'eval-data/part2-ood (sealed; read only to prove no five-word overlap)',
  intents: {}
};

let overlapTotal = 0;
const splitOf = (f) => (f % 10 < 6 ? 'train' : f % 10 < 8 ? 'val' : 'test');

for (const [intent, spec] of Object.entries(SPECS)) {
  const dir = path.join(OUT, intent);
  fs.mkdirSync(dir, { recursive: true });
  if (FAMILIES % spec.plan.length !== 0) throw new Error(`${intent}: ${FAMILIES} families do not divide by plan length ${spec.plan.length}`);
  const splits = { train: [], val: [], test: [] };
  const schedule = balancedSchedule(spec.plan, FAMILIES, SEED + intent.length);
  const overlaps = [];

  for (let f = 0; f < FAMILIES; f += 1) {
    const row = spec.build(schedule[f], f);
    verifyRow(intent, row);
    const counterLabel = COUNTER[intent][row.label];
        const picked = pairClauses(intent, row.label, counterLabel, f, (c, r) => ({
      chosenObj: row.render(row.label, c),
      rejectedObj: row.render(counterLabel, r)
    }));
    const chosen = JSON.stringify(picked.chosenObj);
    const rejected = JSON.stringify(picked.rejectedObj);
    if (!LABEL_SETS[intent].includes(counterLabel)) throw new Error(`${intent}: counter ${counterLabel} outside label set`);
    for (const g of fiveGrams(row.prompt)) {
      if (OOD_GRAMS.has(g)) overlaps.push({ family: f, gram: g });
    }
    splits[splitOf(f)].push({
      prompt: row.prompt,
      chosen,
      rejected,
      label: row.label,
      rejected_label: counterLabel,
      label_kind: 'preference_pair',
      hard_negative: row.hardNegative,
      family: `f${f}`
    });
  }

  if (overlaps.length) {
    overlapTotal += overlaps.length;
    console.error(`${intent}: ${overlaps.length} five-word run(s) shared with the sealed OOD set, e.g. "${overlaps[0].gram}"`);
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
  for (const label of LABEL_SETS[intent]) {
    if ((labels[label] || 0) !== (rejectedLabels[label] || 0)) {
      throw new Error(`${intent}: chosen has ${labels[label] || 0} ${label} but rejected has ${rejectedLabels[label] || 0}`);
    }
  }

  manifest.intents[intent] = {
    train: splits.train.length,
    val: splits.val.length,
    test: splits.test.length,
    labels,
    rejected_labels: rejectedLabels,
    label_set: LABEL_SETS[intent],
    hard_negatives: Object.values(splits).flat().filter((r) => r.hard_negative).length,
    ood_five_word_overlaps: overlaps.length
  };
  console.log(`${intent}: train ${splits.train.length} / val ${splits.val.length} / test ${splits.test.length} | ${JSON.stringify(labels)} | rejected ${JSON.stringify(rejectedLabels)} | ood overlaps ${overlaps.length}`);
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`\nwrote ${OUT}`);
if (overlapTotal > 0) {
  console.error(`\n${overlapTotal} five-word run(s) overlap the sealed OOD set; the set is not usable as training data`);
  process.exit(1);
}
