#!/usr/bin/env node
/**
 * Regression checks for the two defects the blind grade found, driven through the same
 * handleApiRequest the deployment uses.
 *
 * The live site does not change until a merge and a deploy, so these run against the
 * working tree. Every case here is one that was wrong before: a multi-entry ledger read
 * as its last entry, and a stated digest mismatch scored Authentic because the only
 * classified sentence said the signature verifies.
 *
 * Usage: node scripts/test-invoice-doc-regressions.mjs
 */
import http from 'node:http';
import { handleApiRequest } from '../src/handlers.mjs';

const results = [];
const ok = (cond, label, detail = '') => results.push({ ok: Boolean(cond), label, detail });

const server = http.createServer((req, res) => handleApiRequest(req, res));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(route, params) {
  const url = new URL(base + route);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const invoice = (params) => call('/api/miner/invoice-reconcile', params);
const doc = (question) => call('/api/miner/doc-authenticity', { question });

// --- invoice: multi-entry ledgers are summed ------------------------------
{
  const r = await invoice({ invoice: '1000.00', ledger: '600.00 and 400.00' });
  ok(r.body.verdict === 'RECONCILED', 'two ledger entries summing to the invoice reconcile', r.body.verdict);
  ok(r.body.discrepancy === 0, 'the reconciling multi-entry ledger reports zero discrepancy', String(r.body.discrepancy));
}
{
  const r = await invoice({ invoice: '33600.00', ledger: '11200.00, 11200.00, 11200.00' });
  ok(r.body.verdict === 'RECONCILED', 'three comma-separated ledger entries reconcile', r.body.verdict);
}
{
  const r = await invoice({ invoice: '4180.00', ledger: '2500.00 and 1680.00' });
  ok(r.body.verdict === 'RECONCILED', 'two entries with different amounts reconcile', r.body.verdict);
}
{
  const r = await invoice({ invoice: '950.00', ledger: '1000.00 less 50.00 credit' });
  ok(r.body.verdict === 'RECONCILED', 'a credit note is subtracted from the ledger total', r.body.verdict);
}
{
  const r = await invoice({ invoice: '1000.00', ledger: 'total 1,000.00 (600.00 + 400.00)' });
  ok(r.body.verdict === 'RECONCILED', 'a labelled total is not double-counted against its itemisation', r.body.verdict);
}
{
  const r = await invoice({ invoice: '1000.00', ledger: '600.00 and 300.00' });
  ok(r.body.verdict === 'DISCREPANCY_DETECTED', 'a genuine shortfall across entries is still a discrepancy', r.body.verdict);
  ok(r.body.discrepancy === 100, 'the shortfall across entries is reported as 100', String(r.body.discrepancy));
}
{
  // Single-entry behaviour must not regress while multi-entry is fixed.
  const r = await invoice({ invoice: '1000.00', ledger: '900.00' });
  ok(r.body.verdict === 'DISCREPANCY_DETECTED' && r.body.discrepancy === 100, 'single-entry reconciliation is unchanged', `${r.body.verdict}/${r.body.discrepancy}`);
}
{
  const r = await invoice({ invoice: '1000.00', ledger: '1000.00' });
  ok(r.body.verdict === 'RECONCILED' && r.body.discrepancy === 0, 'single-entry match still reconciles', r.body.verdict);
}

// --- document: a stated failure is never Authentic ------------------------
const TAMPERED = [
  ['digest does not match the recomputed bytes; signature verifies; timestamp present.', 'digest does not match'],
  ['signature verification fails; digest matches; timestamp present.', 'signature verification fails'],
  ['a line item was edited so the digest no longer matches; signature valid; timestamp present.', 'digest no longer matches'],
  ['checksum failed on the received file; the signature verifies.', 'checksum failed'],
  ['an invalid signature was found on the payload; the digest matches.', 'invalid signature'],
  ['the payload was altered after signing; the digest matches; timestamp present.', 'altered after signing'],
  ['digest mismatch and signature invalid; timestamp present.', 'digest mismatch and invalid signature'],
];
for (const [question, label] of TAMPERED) {
  const r = await doc(question);
  ok(r.body.verdict === 'Forged', `tampered document is Forged: ${label}`, r.body.verdict);
  ok(r.body.authentic === false, `tampered document is not marked authentic: ${label}`, String(r.body.authentic));
}

// The invariant the blind grade was about: a failing check can never read as Authentic,
// whatever else the prompt says.
for (const [question] of TAMPERED) {
  const r = await doc(`${question} Everything else about this document is in order.`);
  ok(r.body.verdict !== 'Authentic', 'no wording around a failure yields Authentic', `${r.body.verdict} :: ${question.slice(0, 40)}`);
}

// --- document: corroboration bar -----------------------------------------
{
  const r = await doc('signature verifies against the issuer certificate only.');
  ok(r.body.verdict === 'Inconclusive', 'one passing check alone is Inconclusive, not Authentic', r.body.verdict);
}
{
  const r = await doc('Certificate CO-4: digest match, signature chains to the authority, timestamp present, no revocation.');
  ok(r.body.verdict === 'Authentic', 'four corroborating checks are Authentic', r.body.verdict);
}
{
  const r = await doc('Invoice 771: recorded digest matches the recomputed digest, signature valid, timestamp within validity, second reference hash agrees.');
  ok(r.body.verdict === 'Authentic', 'digest plus signature plus timestamp is Authentic', r.body.verdict);
}
{
  const r = await doc('Invoice 773 is mentioned by number only; nothing about its digest or signature is given.');
  ok(r.body.verdict === 'Inconclusive', 'no evidence is Inconclusive', r.body.verdict);
}

server.close();

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else {
    failed += 1;
    console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  }
}
console.log(`\n${results.length - failed}/${results.length} invoice and document regression checks passed`);
process.exit(failed ? 1 : 0);
