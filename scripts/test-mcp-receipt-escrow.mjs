#!/usr/bin/env node
/**
 * Pins the rule that decides whether a paid MCP receipt is explained.
 *
 * Telegraph's escrow 402 scheme pays without a transaction: the node returns an escrow
 * receipt and the miner returns a signal hash, and neither proves the payer was charged.
 * So a LIVE_TELEGRAPH_PAID call with escrow_receipt_only proof, error null, a 0x signal
 * hash, settled false and no tx_hash is a complete explanation -- and a call that dresses
 * up as settled without a transaction hash, or that shows neither settlement nor an
 * explanation, still fails. Receipts are written to a temp directory: nothing here can
 * add or alter evidence in the repository.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyPaidReceipts, isEscrowPaidCall } from './verify-submission.mjs';

const SIG = `0x${'ab'.repeat(32)}`;
const TX = `0x${'cd'.repeat(32)}`;
const ESCROW = {
  mode: 'LIVE_TELEGRAPH_PAID',
  payment_proof: 'escrow_receipt_only',
  error: null,
  settled: false,
  tx_hash: null,
  signal_hash: SIG,
};

const passes = [];
const failures = [];
const equal = (actual, expected, name) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passes.push(name);
  else failures.push(`${name}: expected ${e}, got ${a}`);
};

const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'praman-receipts-'));
const write = (file, doc) => fs.writeFileSync(path.join(fixtures, file), JSON.stringify(doc, null, 2));
const clean = () => {
  for (const f of fs.readdirSync(fixtures)) fs.unlinkSync(path.join(fixtures, f));
};

// The Day-1 receipt shape: paid through escrow, nothing claimed beyond the receipt.
write('2026-12-22.json', {
  date: '2026-12-22',
  mode: 'LIVE_TELEGRAPH_PAID',
  dry_run: false,
  spent_usd: 0,
  calls: [{ miner_id: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', subject: 'SANCTIONS_SCREENING_MATCH', ...ESCROW }],
});
let r = classifyPaidReceipts(fixtures);
equal(r.problems, [], 'escrow receipt: no problems');
equal([r.files, r.totalCalls, r.settledCalls, r.escrowCalls, r.dryRunOnly], [1, 1, 0, 1, false], 'escrow receipt: counted, not settled');
equal(isEscrowPaidCall(ESCROW), true, 'escrow call recognised');

// Claiming settlement without a transaction is the failure this guard exists for.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', ...ESCROW, settled: true }],
});
r = classifyPaidReceipts(fixtures);
equal(r.problems.length, 1, 'settled with no tx_hash: fails');
equal(r.problems[0].includes('claim settled with no transaction hash'), true, 'settled with no tx_hash: named');
equal(r.settledCalls, 0, 'settled with no tx_hash: not counted as settled');

// A fabricated tx_hash is not accepted either, if it is not a transaction hash.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', ...ESCROW, settled: true, tx_hash: '0xdeadbeef' }],
});
r = classifyPaidReceipts(fixtures);
equal(r.problems.length, 1, 'settled with a malformed tx_hash: fails');

// A real transaction hash with settled true is the one shape that counts as settled.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', mode: 'LIVE_TELEGRAPH_PAID', payment_proof: 'onchain_tx', error: null, settled: true, tx_hash: TX, signal_hash: SIG }],
});
r = classifyPaidReceipts(fixtures);
equal([r.problems, r.settledCalls, r.escrowCalls], [[], 1, 0], 'settled with a real tx_hash: counted as settled');

// Escrow mode with a hash that is not 0x + 64 hex is not a receipt.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', ...ESCROW, signal_hash: '0xdeadbeef' }],
});
r = classifyPaidReceipts(fixtures);
equal(r.problems.length, 1, 'escrow call with a bad signal_hash: fails');
equal(r.problems[0].includes('neither settled nor explained'), true, 'escrow call with a bad signal_hash: named');

// An ordinary unexplained call still fails.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', settled: false, tx_hash: null }],
});
r = classifyPaidReceipts(fixtures);
equal(r.problems.length, 1, 'unexplained call: fails');

// An errored call is explained by its error, and an errored escrow call is not counted.
write('2026-12-22.json', {
  date: '2026-12-22',
  dry_run: false,
  calls: [{ miner_id: 'm1', ...ESCROW, error: 'insufficient_escrow_balance' }],
});
r = classifyPaidReceipts(fixtures);
equal([r.problems, r.escrowCalls], [[], 0], 'errored call: explained, not counted as paid');

// A skipped call and a dry run stay pending rather than becoming evidence.
write('2026-12-22.json', { date: '2026-12-22', dry_run: true, calls: [{ miner_id: 'm1', dry_run: true }] });
r = classifyPaidReceipts(fixtures);
equal([r.problems, r.dryRunOnly], [[], true], 'dry run only: pending, no problems');

// A receipt with no date or no calls is still malformed.
write('2026-12-22.json', { calls: [] });
r = classifyPaidReceipts(fixtures);
equal(r.problems.length > 0 && r.problems[0].includes('no date'), true, 'receipt with no date: fails');

// An empty or absent directory is pending, never a pass.
clean();
equal(classifyPaidReceipts(fixtures).files, 0, 'empty directory: no receipts');
equal(classifyPaidReceipts(path.join(fixtures, 'absent')).files, 0, 'absent directory: no receipts');

// One bad receipt among good ones still fails the whole run.
write('2026-12-22.json', { date: '2026-12-22', dry_run: false, calls: [{ miner_id: 'm1', ...ESCROW }] });
fs.writeFileSync(path.join(fixtures, 'not-json.json'), '{ this is not json');
r = classifyPaidReceipts(fixtures);
equal(r.problems.length, 1, 'a malformed file among good ones: fails');
equal(r.problems[0].includes('not JSON'), true, 'a malformed file among good ones: named');

fs.rmSync(fixtures, { recursive: true, force: true });

for (const f of failures) console.log(`FAIL ${f}`);
console.log(`\n${passes.length}/${passes.length + failures.length} paid-receipt checks passed`);
process.exit(failures.length ? 1 : 0);
