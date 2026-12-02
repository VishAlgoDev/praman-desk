// PramanEscrowV2 tests.
// No in-process EVM (@ethereumjs/vm, ganache, hardhat, anvil) is installed, so:
//  1. Offline: compile, digest encoding, EIP-191 sign/recover round trip, malleability, merkle.
//  2. --live: eth_call (simulateContract) revert checks against the deployed Sepolia contract,
//     plus on-chain attestationDigest == off-chain digest for settled deals.
// Stateful revert checks (settle before deliverable, wrong signer, bad split, replay) are also
// run inside scripts/run-praman-escrow-v2-deals.mjs at the exact deal states they need.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { keccak256, toHex, recoverMessageAddress, hashMessage } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  compile, attestationDigest, rejectionDigest, signDigest, malleate, merkleRoot,
  deploymentPath, receiptsPath, publicClient, loadRoles, expectRevert, TEST_USDC
} from './praman-escrow-v2-lib.mjs';

const LIVE = process.argv.includes('--live');
let pass = 0;
let fail = 0;
const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  if (cond) { pass++; console.log(`  PASS ${name}${detail ? ` (${detail})` : ''}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` (${detail})` : ''}`); }
}

const require = createRequire(import.meta.url);
const evms = ['@ethereumjs/vm', 'ganache', 'hardhat', '@nomicfoundation/edr', 'anvil'].filter((m) => {
  try { require.resolve(m); return true; } catch { return false; }
});
console.log(`In-process EVM packages available: ${evms.length ? evms.join(', ') : 'none (using offline checks + Sepolia eth_call)'}`);

console.log('\n[offline] compile');
const { abi, bytecode, warnings, solcVersion } = compile();
check('compiles with solc', bytecode.length > 2, solcVersion);
check('no compiler warnings', warnings.length === 0, warnings.join(' | ').slice(0, 300));
const fnNames = abi.filter((x) => x.type === 'function').map((x) => x.name);
for (const f of ['createDeal', 'submitDeliverable', 'rejectDeliverable', 'settleWithAttestation', 'claimTimeoutRefund', 'getDeal', 'attestationDigest', 'rejectionDigest', 'usedNonce']) {
  check(`abi has ${f}`, fnNames.includes(f));
}

console.log('\n[offline] digest + signature');
const arbiter = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey());
const base = {
  escrow: '0x000000000000000000000000000000000000dEaD',
  dealId: 7,
  deliverableDigest: keccak256(toHex('deliverable')),
  sellerAmount: 800_000n,
  buyerRefund: 200_000n,
  wasmDigest: keccak256(toHex('wasm')),
  receiptsMerkleRoot: keccak256(toHex('root')),
  wasmScoreBps: 8000,
  evalNonce: keccak256(toHex('nonce'))
};
const d0 = attestationDigest(base);
const sig = await signDigest(arbiter, d0);
check('sig is 65 bytes', sig.length === 132);
check('recoverMessageAddress(raw digest) == arbiter', (await recoverMessageAddress({ message: { raw: d0 }, signature: sig })) === arbiter.address);
check('wrong signer recovers to different address', (await recoverMessageAddress({ message: { raw: d0 }, signature: await signDigest(other, d0) })) !== arbiter.address);
check('EIP-191 prefix applied (hashMessage != digest)', hashMessage({ raw: d0 }) !== d0);
const sNum = BigInt('0x' + sig.slice(66, 130));
check('viem signature is low-s', sNum <= 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0n);
const high = malleate(sig);
check('malleated signature is high-s and still recovers off-chain (contract must reject it)',
  BigInt('0x' + high.slice(66, 130)) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0n &&
  (await recoverMessageAddress({ message: { raw: d0 }, signature: high })) === arbiter.address);
for (const [field, val] of [['dealId', 8], ['sellerAmount', 800_001n], ['buyerRefund', 199_999n], ['wasmScoreBps', 8001], ['evalNonce', keccak256(toHex('n2'))], ['escrow', '0x000000000000000000000000000000000000bEEF'], ['chainId', 1], ['deliverableDigest', keccak256(toHex('other'))]]) {
  check(`digest changes when ${field} changes`, attestationDigest({ ...base, [field]: val }) !== d0);
}
const r0 = rejectionDigest({ escrow: base.escrow, dealId: 7, revision: 1, deliverableDigest: base.deliverableDigest, reasonHash: keccak256(toHex('x')) });
check('rejection digest binds revision', r0 !== rejectionDigest({ escrow: base.escrow, dealId: 7, revision: 2, deliverableDigest: base.deliverableDigest, reasonHash: keccak256(toHex('x')) }));
check('rejection digest differs from attestation digest domain', r0 !== d0);

console.log('\n[offline] merkle');
const h = (s) => keccak256(toHex(s));
const m1 = merkleRoot([h('a')]);
check('single-leaf root == keccak(leaf)', m1.root === keccak256(h('a')));
const m3 = merkleRoot([h('a'), h('b'), h('c')]);
check('root is order independent', m3.root === merkleRoot([h('c'), h('a'), h('b')]).root);

if (LIVE) {
  console.log('\n[live] eth_call revert checks on deployed contract');
  const dep = JSON.parse(fs.readFileSync(deploymentPath, 'utf8'));
  const escrow = dep.contractAddress;
  const client = publicClient();
  const { buyer, seller, arbiter: arb } = loadRoles();
  const future = BigInt(Math.floor(Date.now() / 1000) + 86400);
  const create = (args) => ({ address: escrow, abi, functionName: 'createDeal', account: buyer.address, args });
  const cases = [
    ['buyer == seller rejected', create([buyer.address, arb.address, TEST_USDC, 1n, future, h('t')]), 'SellerIsBuyer'],
    ['arbiter == buyer rejected', create([seller.address, buyer.address, TEST_USDC, 1n, future, h('t')]), 'ArbiterIsBuyer'],
    ['arbiter == seller rejected', create([seller.address, seller.address, TEST_USDC, 1n, future, h('t')]), 'ArbiterIsSeller'],
    ['zero seller rejected', create(['0x0000000000000000000000000000000000000000', arb.address, TEST_USDC, 1n, future, h('t')]), 'ZeroAddress'],
    ['zero amount rejected', create([seller.address, arb.address, TEST_USDC, 0n, future, h('t')]), 'ZeroAmount'],
    ['past deadline rejected', create([seller.address, arb.address, TEST_USDC, 1n, 1n, h('t')]), 'DeadlineInPast'],
    ['non-token (EOA) rejected', create([seller.address, arb.address, buyer.address, 1n, future, h('t')]), 'TokenCallFailed'],
    ['unknown deal rejected', { address: escrow, abi, functionName: 'claimTimeoutRefund', account: buyer.address, args: [10_000n] }, 'DealNotFound']
  ];
  for (const [name, params, expected] of cases) {
    const r = await expectRevert(client, params, expected);
    check(name, r.ok, `${r.errorName}${r.note ? ' ' + r.note : ''}`);
  }
  if (fs.existsSync(receiptsPath)) {
    const rec = JSON.parse(fs.readFileSync(receiptsPath, 'utf8'));
    for (const deal of rec.deals.filter((d) => d.attestation)) {
      const a = deal.attestation;
      const onchain = await client.readContract({
        address: escrow, abi, functionName: 'attestationDigest',
        args: [BigInt(deal.dealId), BigInt(a.sellerAmount), BigInt(a.buyerRefund), a.wasmDigest, a.receiptsMerkleRoot, a.wasmScoreBps, a.evalNonce]
      });
      check(`deal ${deal.dealId}: on-chain attestationDigest == off-chain`, onchain === a.digest);
      const replay = await expectRevert(client, {
        address: escrow, abi, functionName: 'settleWithAttestation', account: buyer.address,
        args: [BigInt(deal.dealId), BigInt(a.sellerAmount), BigInt(a.buyerRefund), a.wasmDigest, a.receiptsMerkleRoot, a.wasmScoreBps, a.evalNonce, a.signature]
      }, 'NonceUsed');
      check(`deal ${deal.dealId}: replayed signature rejected`, replay.ok, replay.errorName);
      const refund = await expectRevert(client, { address: escrow, abi, functionName: 'claimTimeoutRefund', account: buyer.address, args: [BigInt(deal.dealId)] }, 'InvalidState');
      check(`deal ${deal.dealId}: timeout refund after settlement rejected`, refund.ok, refund.errorName);
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
