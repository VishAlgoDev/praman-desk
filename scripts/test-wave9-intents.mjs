#!/usr/bin/env node
/**
 * Unit + negative-control test suite for Wave-9 blockchain payment security intents.
 * Offline-safe assertions for parsing, lookalike detection, signing risk, and empty-input honesty.
 */
import assert from 'node:assert/strict';
import {
  verifyStablecoinPeg,
  verifyTokenSecurity,
  checkBlockchainAddressRisk,
  detectAddressPoisoning,
  assessTxSigningRisk,
  verifyPaymentDestination,
  traceSourceOfFunds,
  simulateTransaction,
} from '../src/intelligence/wave9-security-intents.mjs';

let passed = 0;
async function check(name, fn) {
  await fn();
  console.log(`PASS  ${name}`);
  passed++;
}

const mockSdn = async () => new Map([['0xd90e2f925da726b50c4ed8d0fb90ad053324f31b', '36789']]);

await check('stablecoin-peg abstains cleanly on empty input', async () => {
  const out = await verifyStablecoinPeg({});
  assert.equal(out.ok, false);
  assert.equal(out.peg_status, 'unknown');
});

await check('token-security abstains cleanly on empty input', async () => {
  const out = await verifyTokenSecurity({});
  assert.equal(out.ok, false);
  assert.equal(out.honeypot, false);
});

await check('address-risk rejects invalid address honestly', async () => {
  const out = await checkBlockchainAddressRisk({ address: 'not-an-address' }, mockSdn);
  assert.equal(out.ok, false);
  assert.equal(out.risk_level, 'LOW');
});

await check('address-risk flags OFAC SDN EVM match CRITICAL', async () => {
  const out = await checkBlockchainAddressRisk({
    address: '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
    chain: 'ethereum',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.risk_level, 'CRITICAL');
  assert.ok(out.risk_score >= 0.99);
  assert.ok(out.signals.some((s) => s.includes('OFAC_SDN_MATCH')));
});

await check('address-poisoning detects look-alike vanity impersonation', async () => {
  const out = await detectAddressPoisoning({
    address: '0xd8dA6B0000000000000000000000000000a96045',
    intended_address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    chain: 'ethereum',
  });
  assert.equal(out.ok, true);
  assert.equal(out.poisoned, true);
  assert.equal(out.matched_address, '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045');
});

await check('address-poisoning clears exact match', async () => {
  const out = await detectAddressPoisoning({
    address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    intended_address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    chain: 'ethereum',
  });
  assert.equal(out.ok, true);
  assert.equal(out.poisoned, false);
  assert.equal(out.matched_address, null);
});

await check('tx-signing-risk rejects unlimited approval to phishing origin', async () => {
  const out = await assessTxSigningRisk({
    payload: 'approve(0x1234567890123456789012345678901234567890, type(uint256).max)',
    chain: 'ethereum',
    origin: 'https://claim-airdrop.xyz',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.recommendation, 'reject');
  assert.ok(['HIGH', 'CRITICAL'].includes(out.risk_level));
});

await check('tx-signing-risk rejects OFAC counterparty inside payload', async () => {
  const out = await assessTxSigningRisk({
    payload: 'transfer 1 ETH to 0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
    chain: 'ethereum',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.recommendation, 'reject');
  assert.equal(out.risk_level, 'CRITICAL');
});

await check('tx-signing-risk allows benign message', async () => {
  const out = await assessTxSigningRisk({
    payload: 'Sign in to example.org with nonce 42',
    chain: 'ethereum',
    origin: 'https://example.org',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.recommendation, 'sign');
  assert.equal(out.risk_level, 'LOW');
});

await check('payment-destination blocks zero burn address', async () => {
  const out = await verifyPaymentDestination({
    address: '0x0000000000000000000000000000000000000000',
    recipient: 'Burn',
    chain: 'ethereum',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.verified, false);
});

await check('payment-destination rejects invalid non-ENS input honestly', async () => {
  const out = await verifyPaymentDestination({
    address: 'invalid-destination',
    recipient: 'Nobody',
    chain: 'ethereum',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.verified, false);
  assert.equal(out.resolved_address, null);
});

await check('source-of-funds identifies known mixer immediately at 0 hops', async () => {
  const out = await traceSourceOfFunds({
    subject: '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
    chain: 'ethereum',
    source: 'sanctioned',
  }, mockSdn);
  assert.equal(out.ok, true);
  assert.equal(out.source_category, 'sanctioned');
  assert.equal(out.confirmed, true);
  assert.equal(out.hops, 0);
});

await check('tx-simulation rejects missing target honestly', async () => {
  const out = await simulateTransaction({ transaction: '{}', chain: 'ethereum' });
  assert.equal(out.ok, false);
  assert.equal(out.success, false);
});

console.log(`\n${passed}/${passed} Wave-9 intent checks passed`);
