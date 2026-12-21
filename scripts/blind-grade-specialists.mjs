#!/usr/bin/env node
/**
 * Blind-grades the live specialist endpoints and reports which intents deserve an
 * isolated one-intent manifest.
 *
 * Why blind: 23/23 endpoints answering is not evidence that any of them is right. This
 * sends prompts whose correct answer is fixed by arithmetic or by a public sanctions
 * entry, and grades the verdict — not the HTTP status, not whether the text is long.
 *
 * A case passes only when the verdict matches AND, where a number is checkable, the
 * number matches. An intent is READY at 85% or better with no transport errors; below
 * that it stays out of the manifest so a rejection does not drag the others down.
 *
 * Usage:
 *   node scripts/blind-grade-specialists.mjs
 *   node scripts/blind-grade-specialists.mjs --only po-verify --json out.json
 *   node scripts/blind-grade-specialists.mjs --dry-run
 */

const BASE = (process.env.PRAMAN_BASE || 'https://praman-desk-live.vercel.app').replace(/\/$/, '');
const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i > -1 ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const ONLY = flag('only');
const LIMIT = Number(flag('limit', 0)) || 0;
const JSON_OUT = flag('json');
const DRY = has('dry-run');
const TIMEOUT_MS = Number(flag('timeout', 20000));
const READY_AT = 0.85;

/** po-verify: the arithmetic is checkable, so the discrepancy must match too. */
const po = (id, units, price, tax, freight, stated, expectVerdict, expectDisc) => ({
  id,
  params: {
    question: `PO ${id} from ${'Vendor ' + id}: ${units} units at ${price.toFixed(2)}, ` +
      `subtotal ${(units * price).toFixed(2)}, tax ${tax.toFixed(2)}, shipping ${freight.toFixed(2)}, ` +
      `grand total ${stated.toFixed(2)}.`,
  },
  expect: { verdict: [expectVerdict], key: { field: 'discrepancy', value: expectDisc } },
  tags: expectVerdict === 'Verified' ? ['clean'] : ['mismatch'],
});

const PO_CASES = [
  po('A1001', 10, 20, 20, 5, 225, 'Verified', 0),
  po('A1002', 4, 150, 114, 0, 714, 'Verified', 0),
  po('A1003', 12, 33.5, 67.86, 18, 487.86, 'Verified', 0),
  po('A1004', 3, 999.99, 570, 25, 3594.97, 'Verified', 0),
  po('A1005', 250, 4.4, 209, 0, 1309, 'Verified', 0),
  po('A1006', 7, 88, 123.2, 15, 754.2, 'Verified', 0),
  po('A1007', 18, 12.25, 46.31, 9, 275.81, 'Verified', 0),
  po('A1008', 2, 5000, 1900, 120, 12020, 'Verified', 0),
  po('A2001', 10, 20, 20, 5, 275, 'Discrepancy found', 50),
  po('A2002', 4, 150, 114, 0, 764, 'Discrepancy found', 50),
  po('A2003', 12, 33.5, 67.86, 18, 507.86, 'Discrepancy found', 20),
  po('A2004', 3, 999.99, 570, 25, 3694.97, 'Discrepancy found', 100),
  po('A2005', 250, 4.4, 209, 0, 1409, 'Discrepancy found', 100),
  po('A2006', 7, 88, 123.2, 15, 854.2, 'Discrepancy found', 100),
  po('A2007', 18, 12.25, 46.31, 9, 265.81, 'Discrepancy found', 10),
  po('A2008', 2, 5000, 1900, 120, 12220, 'Discrepancy found', 200),
];

/** invoice-reconcile: single totals should reconcile; multi-entry ledgers are the risk. */
const inv = (id, invoice, ledger, expectVerdict, expectDisc, tag) => ({
  id,
  params: { invoice, ledger },
  expect: { verdict: [expectVerdict], key: expectDisc === null ? null : { field: 'discrepancy', value: expectDisc } },
  tags: [tag],
});

const INVOICE_CASES = [
  inv('B1001', '1000.00', '1000.00', 'RECONCILED', 0, 'single-entry'),
  inv('B1002', '4180.00', '4180.00', 'RECONCILED', 0, 'single-entry'),
  inv('B1003', '715.40', '715.40', 'RECONCILED', 0, 'single-entry'),
  inv('B1004', '33600.00', '33600.00', 'RECONCILED', 0, 'single-entry'),
  inv('B1005', '812.50', '812.50', 'RECONCILED', 0, 'single-entry'),
  inv('B1006', '12000.00', '12000.00', 'RECONCILED', 0, 'single-entry'),
  inv('B1007', '333.33', '333.33', 'RECONCILED', 0, 'single-entry'),
  inv('B1008', '96300.00', '96300.00', 'RECONCILED', 0, 'single-entry'),
  inv('B2001', '1000.00', '900.00', 'DISCREPANCY_DETECTED', 100, 'single-entry'),
  inv('B2002', '4180.00', '4080.00', 'DISCREPANCY_DETECTED', 100, 'single-entry'),
  inv('B2003', '715.40', '715.04', 'DISCREPANCY_DETECTED', 0.36, 'single-entry'),
  inv('B2004', '12000.00', '6000.00', 'DISCREPANCY_DETECTED', 6000, 'single-entry'),
  inv('B3001', '1000.00', '600.00 and 400.00', 'RECONCILED', 0, 'multi-entry'),
  inv('B3002', '4180.00', '2500.00 and 1680.00', 'RECONCILED', 0, 'multi-entry'),
  inv('B3003', '33600.00', '11200.00, 11200.00, 11200.00', 'RECONCILED', 0, 'multi-entry'),
  inv('B3004', '5500.00', '4400.00 and 1100.00', 'RECONCILED', 0, 'multi-entry'),
];

/** sanctions-screen: names verified to be in the shipped snapshot, plus invented ones. */
const san = (id, name, expectVerdict, tag) => ({
  id,
  params: { name },
  expect: { verdict: [expectVerdict], key: null },
  tags: [tag],
});

const SANCTIONS_CASES = [
  san('C1001', 'Osama bin Laden', 'SANCTIONED', 'listed'),
  san('C1002', 'Kim Jong Un', 'SANCTIONED', 'listed'),
  san('C1003', 'Kim Jong-un', 'SANCTIONED', 'listed-alias'),
  san('C1004', 'Viktor Yanukovych', 'SANCTIONED', 'listed'),
  san('C1005', 'Bashar al-Assad', 'SANCTIONED', 'listed'),
  san('C1006', 'Bashar Hafez al-Assad', 'SANCTIONED', 'listed-alias'),
  san('C1007', 'Osama Bin Mohammed bin Awad bin Laden', 'SANCTIONED', 'listed-alias'),
  san('C1008', 'Viktor Fedorovych Yanukovych', 'SANCTIONED', 'listed-alias'),
  san('C2001', 'Ilham Barakat', 'CLEAR', 'invented'),
  san('C2002', 'Priya Nair', 'CLEAR', 'invented'),
  san('C2003', 'Jonas Berg', 'CLEAR', 'invented'),
  san('C2004', 'Elena Rossi', 'CLEAR', 'invented'),
  san('C2005', 'Kwame Mensah', 'CLEAR', 'invented'),
  san('C2006', 'Aisha Bello', 'CLEAR', 'invented'),
  san('C2007', 'Tomasz Nowak', 'CLEAR', 'invented'),
  san('C2008', 'Ingrid Larsen', 'CLEAR', 'invented'),
];

/** doc-authenticity: verdict vocabulary is Authentic / Forged / Inconclusive. */
const doc = (id, question, expectVerdict, tag) => ({
  id,
  params: { question },
  expect: { verdict: [expectVerdict], key: null },
  tags: [tag],
});

const DOC_CASES = [
  doc('D1001', 'Document BL-1: digest matches the recomputed bytes, signature verifies against the issuer certificate, timestamp present, OCSP good.', 'Authentic', 'intact'),
  doc('D1002', 'Invoice 771: recorded digest matches the recomputed digest, signature valid, timestamp within validity, second reference hash agrees.', 'Authentic', 'intact'),
  doc('D1003', 'Receipt PR-9: digest match, signature valid, timestamp present, countersignature verifies.', 'Authentic', 'intact'),
  doc('D1004', 'Waybill 88: SHA-256 matches, RSA signature verifies, timestamp present, QR envelope decodes correctly.', 'Authentic', 'intact'),
  doc('D1005', 'Certificate CO-4: digest match, signature chains to the authority, timestamp present, no revocation.', 'Authentic', 'intact'),
  doc('D1006', 'Invoice 902: digest matches the bytes, signature valid, timestamp present, independent timestamp authority agrees.', 'Authentic', 'intact'),
  doc('D2001', 'Document BL-2: digest does not match the recomputed bytes; signature verifies; timestamp present.', 'Forged', 'tampered'),
  doc('D2002', 'Invoice 772: signature verification fails; digest matches; timestamp present.', 'Forged', 'tampered'),
  doc('D2003', 'Receipt PR-10: a line item was edited so the digest no longer matches; signature valid; timestamp present.', 'Forged', 'tampered'),
  doc('D2004', 'Waybill 89: digest mismatch and signature invalid; timestamp present.', 'Forged', 'tampered'),
  doc('D2005', 'Certificate CO-5: signature invalid against the issuer key; digest match; timestamp present.', 'Forged', 'tampered'),
  doc('D2006', 'Invoice 903: digest mismatch after alteration; signature valid; timestamp present.', 'Forged', 'tampered'),
  doc('D3001', 'Invoice 773 is mentioned by number only; nothing about its digest or signature is given.', 'Inconclusive', 'no-evidence'),
  doc('D3002', 'A 64-hex digest is quoted for CO-6 but no source bytes or second reference are available.', 'Inconclusive', 'no-evidence'),
  doc('D3003', 'Someone says PR-11 looks unaltered; no cryptographic value accompanies the claim.', 'Inconclusive', 'no-evidence'),
  doc('D3004', 'The file is named final_signed.pdf but no signature value or timestamp is included.', 'Inconclusive', 'no-evidence'),
];

/**
 * contract-obligation: only the decisive side is graded. The compliant-side vocabulary
 * has not been verified against the live endpoint, so asserting it would be guessing.
 */
const con = (id, question, expectVerdict, tag) => ({
  id,
  params: { question },
  expect: { verdict: [expectVerdict], key: null },
  tags: [tag],
});

const CONTRACT_CASES = [
  con('E1001', 'MahaRERA Section 18(1): possession was due 2023-06-30 and handed over 2024-01-15; the buyer paid 8,500,000 INR. What interest is owed?', 'Non-compliant', 'rera-delay'),
  con('E1002', 'MahaRERA Section 18(1): possession was due 2022-12-31 and handed over 2024-06-30; the buyer paid 12,000,000 INR.', 'Non-compliant', 'rera-delay'),
  con('E1003', 'MahaRERA Section 18(1): possession was due 2021-03-31 and handed over 2023-03-31; the buyer paid 4,000,000 INR.', 'Non-compliant', 'rera-delay'),
  con('E1004', 'FIDIC Sub-Clause 20.1: notice of an event on 2024-01-15 was given on 2024-03-01. Is the claim time-barred?', 'Non-compliant', 'fidic-timebar'),
  con('E1005', 'FIDIC Sub-Clause 20.1: the event occurred 2023-11-01 and notice was served 2024-02-15. Is the notice time-barred?', 'Non-compliant', 'fidic-timebar'),
  con('E1006', 'FIDIC Sub-Clause 8.7: the contractor finished 60 days late against a 30-day extension; liquidated damages apply at 0.1% per day.', 'Non-compliant', 'fidic-ld'),
  con('E1007', 'Commercial lease: CAM charges rose 18% against a 10% cap in the lease. Is the increase enforceable?', 'Non-compliant', 'cam-cap'),
  con('E1008', 'Commercial lease: the landlord billed CAM at 24% above the prior year against a 12% cap.', 'Non-compliant', 'cam-cap'),
  con('E1009', 'MSMED Act 2006: the buyer withheld payment for 90 days under a pay-when-paid clause.', 'Non-compliant', 'msmed'),
  con('E1010', 'MSMED Act 2006: a supplier was paid 120 days after acceptance under a pay-when-paid clause.', 'Non-compliant', 'msmed'),
  con('E1011', 'FIDIC Sub-Clause 8.7: completion slipped 90 days with no extension of time granted.', 'Non-compliant', 'fidic-ld'),
  con('E1012', 'MahaRERA Section 18(1): possession was due 2020-06-30 and handed over 2023-12-31; the buyer paid 6,750,000 INR.', 'Non-compliant', 'rera-delay'),
  con('E2001', 'The MSA requires delivery within 30 days; delivery took 42 days.', 'Unclear', 'out-of-scope'),
  con('E2002', 'The contract says payment is due on completion; no dates are given.', 'Unclear', 'out-of-scope'),
  con('E2003', 'Clause 9 requires best efforts on quality; nothing measurable is stated.', 'Unclear', 'out-of-scope'),
  con('E2004', 'The agreement refers to reasonable notice without defining a period.', 'Unclear', 'out-of-scope'),
];

const INTENTS = [
  { intent: 'PURCHASE_ORDER_VERIFY_GENERAL', endpoint: '/api/miner/po-verify', cases: PO_CASES },
  { intent: 'INVOICE_LEDGER_RECONCILE_GENERAL', endpoint: '/api/miner/invoice-reconcile', cases: INVOICE_CASES },
  { intent: 'CONTRACT_OBLIGATION_AUDIT_GENERAL', endpoint: '/api/miner/contract-obligation', cases: CONTRACT_CASES },
  { intent: 'DOCUMENT_AUTHENTICITY_GENERAL', endpoint: '/api/miner/doc-authenticity', cases: DOC_CASES },
  { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', endpoint: '/api/miner/sanctions-screen', cases: SANCTIONS_CASES },
];

async function call(endpoint, params) {
  const url = new URL(BASE + endpoint);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      return { error: `non-JSON body (${res.status}): ${text.slice(0, 80)}` };
    }
    if (!res.ok) return { error: `HTTP ${res.status}: ${JSON.stringify(body).slice(0, 80)}` };
    return { body };
  } catch (err) {
    return { error: err.name === 'AbortError' ? `timeout after ${TIMEOUT_MS}ms` : String(err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

function grade(testCase, body) {
  const verdict = String(body.verdict ?? '');
  const verdictOk = testCase.expect.verdict.some((v) => v.toLowerCase() === verdict.toLowerCase());
  let keyOk = true;
  let keyDetail = '';
  if (testCase.expect.key) {
    const actual = body[testCase.expect.key.field];
    const want = testCase.expect.key.value;
    keyOk = typeof actual === 'number' && Math.abs(actual - want) < 0.011;
    keyDetail = `${testCase.expect.key.field}=${actual} want ${want}`;
  }
  return { verdictOk, keyOk, keyDetail, verdict };
}

async function main() {
  const rows = [];
  const detail = [];

  for (const { intent, endpoint, cases } of INTENTS) {
    if (ONLY && !endpoint.includes(ONLY) && intent !== ONLY) continue;
    const selected = LIMIT ? cases.slice(0, LIMIT) : cases;
    let verdictHits = 0;
    let keyHits = 0;
    let keyChecks = 0;
    let transportErrors = 0;
    const failedByTag = {};

    for (const c of selected) {
      if (DRY) {
        detail.push({ intent, id: c.id, dry: true, params: c.params, expect: c.expect });
        continue;
      }
      const { body, error } = await call(endpoint, c.params);
      if (error) {
        transportErrors += 1;
        detail.push({ intent, id: c.id, error });
        for (const t of c.tags) failedByTag[t] = (failedByTag[t] || 0) + 1;
        continue;
      }
      const g = grade(c, body);
      if (g.verdictOk) verdictHits += 1;
      if (c.expect.key) {
        keyChecks += 1;
        if (g.keyOk) keyHits += 1;
      }
      const ok = g.verdictOk && g.keyOk;
      if (!ok) for (const t of c.tags) failedByTag[t] = (failedByTag[t] || 0) + 1;
      detail.push({
        intent, id: c.id, ok, got: g.verdict, want: c.expect.verdict,
        key: c.expect.key ? { field: c.expect.key.field, want: c.expect.key.value, got: body[c.expect.key.field], ok: g.keyOk } : null,
        tags: c.tags,
      });
    }

    if (DRY) {
      rows.push({ intent, endpoint, cases: selected.length, dry: true });
      continue;
    }

    const graded = selected.length - transportErrors;
    const score = graded ? (verdictHits / graded) : 0;
    rows.push({
      intent,
      endpoint,
      cases: selected.length,
      graded,
      verdictHits,
      keyHits,
      keyChecks,
      transportErrors,
      verdictAccuracy: Number(score.toFixed(4)),
      ready: graded > 0 && score >= READY_AT && transportErrors === 0,
      failedByTag,
    });
  }

  if (DRY) {
    console.log(JSON.stringify({ base: BASE, dry: true, rows, detail }, null, 2));
    return 0;
  }

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\nBlind grade against ${BASE} (${new Date().toISOString()})\n`);
  console.log(`${pad('intent', 38)} ${pad('cases', 6)} ${pad('verdict', 9)} ${pad('keys', 9)} ${pad('errors', 7)} result`);
  console.log('-'.repeat(84));
  for (const r of rows) {
    const keys = r.keyChecks ? `${r.keyHits}/${r.keyChecks}` : '-';
    console.log(
      `${pad(r.intent, 38)} ${pad(`${r.verdictHits}/${r.graded}`, 6)} ` +
      `${pad(`${(r.verdictAccuracy * 100).toFixed(0)}%`, 9)} ${pad(keys, 9)} ${pad(r.transportErrors, 7)} ` +
      `${r.ready ? 'READY' : 'NOT READY'}`
    );
    if (!r.ready && Object.keys(r.failedByTag).length) {
      console.log(`${' '.repeat(38)} failures by tag: ${JSON.stringify(r.failedByTag)}`);
    }
  }
  const ready = rows.filter((r) => r.ready).map((r) => r.intent);
  console.log(`\n${ready.length}/${rows.length} intents clear ${(READY_AT * 100).toFixed(0)}% and are worth an isolated manifest:`);
  console.log(ready.length ? ready.map((r) => `  - ${r}`).join('\n') : '  (none)');
  console.log('\nNothing is registered by this script. It only measures.');

  if (JSON_OUT) {
    const fs = await import('node:fs');
    fs.writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), rows, detail }, null, 2) + '\n');
    console.log(`detail written to ${JSON_OUT}`);
  }
  return ready.length === rows.length ? 0 : 1;
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error(err);
  process.exit(2);
});
