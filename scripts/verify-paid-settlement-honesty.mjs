#!/usr/bin/env node
/**
 * Pins the rule that decides whether a paid Telegraph call counts as settled.
 *
 * A signal hash proves the miner answered and an escrow receipt hash proves the node wrote a
 * receipt, but neither proves the payer was charged. Only a transaction hash does, so `settled`
 * must be false without one. This guards the accounting in evidence/mcp-paid records, where a
 * "settled" call is what the Season II paid-session count rests on.
 *
 * Usage:
 *   node scripts/verify-paid-settlement-honesty.mjs
 */
import { classifySettlement } from '../examples/lib/telegraph-live-buyer.mjs';

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const TX = '0x' + 'a'.repeat(64);
const RECEIPT = 'sha256:' + 'b'.repeat(64);
const SIGNAL = 'sha256:' + 'c'.repeat(64);

console.log('classifySettlement');
check('a confirmed transaction settles the call', () => {
  const out = classifySettlement({ ok: true, txHash: TX, receiptHash: RECEIPT, signalHash: SIGNAL });
  equal(out.settled, true, 'settled');
  equal(out.payment_proof, 'onchain_tx', 'payment_proof');
});

check('a receipt without a transaction does not settle the call', () => {
  const out = classifySettlement({ ok: true, txHash: null, receiptHash: RECEIPT, signalHash: SIGNAL });
  equal(out.settled, false, 'settled');
  equal(out.payment_proof, 'escrow_receipt_only', 'payment_proof');
});

check('a signal hash alone does not settle the call', () => {
  const out = classifySettlement({ ok: true, signalHash: SIGNAL });
  equal(out.settled, false, 'settled');
  equal(out.payment_proof, 'signal_only', 'payment_proof');
});

check('a response with no proof at all does not settle the call', () => {
  const out = classifySettlement({ ok: true });
  equal(out.settled, false, 'settled');
  equal(out.payment_proof, 'none', 'payment_proof');
});

check('a failed response never settles, even with a transaction hash', () => {
  const out = classifySettlement({ ok: false, txHash: TX });
  equal(out.settled, false, 'settled');
  equal(out.payment_proof, 'onchain_tx', 'payment_proof');
});

check('an offline simulation never settles', () => {
  const out = classifySettlement({ ok: false, txHash: null, receiptHash: null, signalHash: null });
  equal(out.settled, false, 'settled');
});

console.log(`\n${passed}/${passed + failures.length} checks passed`);
if (failures.length) process.exit(1);
