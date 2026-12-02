// Execute live PramanEscrowV2 deals on Ethereum Sepolia and record every tx.
//   Deal A: fund 1.00 -> bad deliverable -> arbiter-signed rejection -> corrected deliverable -> full release.
//   Deal B: fund 1.00 -> deliverable -> arbiter-signed 0.80 / 0.20 split -> replay attempt (eth_call).
//   Deal C: fund 0.10 with a ~75 s deadline -> claimTimeoutRefund after expiry.
// Roles: buyer = CONTRIBUTOR, seller = AUX_CONTRIBUTOR, arbiter = AUX3_CONTRIBUTOR (signs only, never sends a tx).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { keccak256, toHex, formatUnits, formatEther, parseEther, parseEventLogs } from 'viem';
import {
  deploymentPath, receiptsPath, abiPath, TEST_USDC, CHAIN_ID, erc20Abi, STATE_LABELS,
  publicClient, walletClient, loadRoles, attestationDigest, rejectionDigest, signDigest,
  malleate, merkleRoot, wasmDigest as computeWasmDigest, expectRevert, etherscanTx
} from './praman-escrow-v2-lib.mjs';

const dep = JSON.parse(fs.readFileSync(deploymentPath, 'utf8'));
const abi = JSON.parse(fs.readFileSync(abiPath, 'utf8'));
const escrow = dep.contractAddress;
const client = publicClient();
const { buyer, seller, arbiter } = loadRoles();
const wallets = { buyer: walletClient(buyer), seller: walletClient(seller) };
const h = (s) => keccak256(toHex(s));
const nonce = () => `0x${crypto.randomBytes(32).toString('hex')}`;
const WASM = computeWasmDigest();

const txs = [];
const revertChecks = [];
const deals = [];
const out = {
  contract: 'PramanEscrowV2',
  network: 'ethereum-sepolia',
  chainId: CHAIN_ID,
  contractAddress: escrow,
  token: TEST_USDC,
  roles: { buyer: buyer.address, seller: seller.address, arbiter: arbiter.address },
  arbiterNote: 'The arbiter key only signs EIP-191 messages; its signatures were relayed by the buyer or seller.',
  wasmDigest: WASM,
  wasmDigestSource: 'sha256(comparator/comparator.wasm)',
  transactions: txs,
  deals,
  revertChecks
};

function save() {
  out.recordedAt = new Date().toISOString();
  fs.writeFileSync(receiptsPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
}

// Public RPCs are load-balanced; a read right after a receipt can hit a node that has not
// imported that block yet. Every read/eth_call is pinned to the latest confirmed tx block
// and retried until a node that has the block answers.
let lastBlock = 0n;
async function pinned(fn) {
  for (let i = 0; ; i++) {
    try {
      const head = await client.getBlockNumber();
      const blockNumber = head > lastBlock ? head : lastBlock;
      return await fn(blockNumber);
    } catch (err) {
      if (i >= 8) throw err;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function send(role, functionName, args, purpose, deal, { address = escrow, contractAbi = abi } = {}) {
  const account = role === 'buyer' ? buyer : seller;
  const hash = await wallets[role].writeContract({ address, abi: contractAbi, functionName, args });
  const rcpt = await client.waitForTransactionReceipt({ hash });
  if (rcpt.blockNumber > lastBlock) lastBlock = rcpt.blockNumber;
  const rec = {
    deal, purpose, function: functionName, from: account.address, fromRole: role, to: address,
    txHash: hash, blockNumber: Number(rcpt.blockNumber), gasUsed: Number(rcpt.gasUsed),
    status: rcpt.status, etherscanUrl: etherscanTx(hash)
  };
  txs.push(rec);
  save();
  console.log(`  [${rcpt.status}] ${deal ?? '-'} ${functionName} by ${role}: ${hash} (block ${rcpt.blockNumber})`);
  if (rcpt.status !== 'success') throw new Error(`${functionName} reverted on-chain: ${hash}`);
  return { hash, rcpt };
}

async function mustRevert(deal, name, params, expected) {
  let r;
  for (let i = 0; i < 6; i++) {
    // Pin to lastBlock exactly: a state-dependent check must see the latest confirmed tx.
    r = await expectRevert(client, { address: escrow, abi, blockNumber: lastBlock || undefined, ...params }, expected);
    if (r.errorName && r.errorName !== 'unknown') break;
    await new Promise((res) => setTimeout(res, 3000));
  }
  revertChecks.push({ deal, check: name, expectedError: expected, observedError: r.errorName, pass: r.ok, method: 'eth_call (viem simulateContract)' });
  save();
  console.log(`  ${r.ok ? 'PASS' : 'FAIL'} revert: ${name} -> ${r.errorName}`);
  if (!r.ok) throw new Error(`Revert check failed: ${name} (${r.errorName} ${r.note ?? ''})`);
}

const read = (params) => pinned((blockNumber) => client.readContract({ ...params, blockNumber }));
const getDeal = (id) => read({ address: escrow, abi, functionName: 'getDeal', args: [id] });
const usdc = (a) => read({ address: TEST_USDC, abi: erc20Abi, functionName: 'balanceOf', args: [a] });
async function balances() {
  const r = {};
  for (const [role, a] of [['buyer', buyer.address], ['seller', seller.address], ['arbiter', arbiter.address], ['escrow', escrow]]) {
    r[role] = { address: a, testUsdcMicro: (await usdc(a)).toString(), eth: formatEther(await client.getBalance({ address: a })) };
    r[role].testUsdc = formatUnits(BigInt(r[role].testUsdcMicro), 6);
  }
  return r;
}

async function createDeal(label, amount, deadline, termsText) {
  const termsHash = h(termsText);
  const { hash, rcpt } = await send('buyer', 'createDeal', [seller.address, arbiter.address, TEST_USDC, amount, deadline, termsHash], `fund ${formatUnits(amount, 6)} test-USDC`, label);
  const ev = parseEventLogs({ abi, logs: rcpt.logs, eventName: 'DealFunded' })[0];
  const dealId = ev.args.dealId;
  const d = { label, dealId: Number(dealId), amountMicro: amount.toString(), deadline: Number(deadline), termsText, termsHash, createTx: hash };
  deals.push(d);
  return { dealId, d };
}

async function signReject(dealId, reasonText, signer = arbiter) {
  const cur = await getDeal(dealId);
  const reasonHash = h(reasonText);
  const digest = rejectionDigest({ escrow, dealId, revision: cur.revision, deliverableDigest: cur.deliverableDigest, reasonHash });
  const onchain = await read({ address: escrow, abi, functionName: 'rejectionDigest', args: [dealId, reasonHash] });
  if (onchain !== digest) throw new Error('rejectionDigest mismatch between contract and script');
  return { reasonHash, digest, signature: await signDigest(signer, digest), revision: cur.revision };
}

async function signSettle(dealId, p, signer = arbiter) {
  const cur = await getDeal(dealId);
  const digest = attestationDigest({ escrow, dealId, deliverableDigest: cur.deliverableDigest, ...p });
  const onchain = await read({ address: escrow, abi, functionName: 'attestationDigest', args: [dealId, p.sellerAmount, p.buyerRefund, p.wasmDigest, p.receiptsMerkleRoot, p.wasmScoreBps, p.evalNonce] });
  if (onchain !== digest) throw new Error('attestationDigest mismatch between contract and script');
  return { digest, signature: await signDigest(signer, digest) };
}
const settleArgs = (dealId, p, sig) => [dealId, p.sellerAmount, p.buyerRefund, p.wasmDigest, p.receiptsMerkleRoot, p.wasmScoreBps, p.evalNonce, sig];

async function main() {
  if ((await client.getChainId()) !== CHAIN_ID) throw new Error('RPC is not Sepolia');
  console.log(`PramanEscrowV2 ${escrow}`);
  console.log(`buyer ${buyer.address} | seller ${seller.address} | arbiter ${arbiter.address}`);

  const TOTAL = 2_100_000n;
  const RESUME = process.argv.includes('--resume');
  let A;
  let sub1;
  let rejTx;
  let rej;
  if (RESUME) {
    // Continue Deal A from its on-chain Rejected state using the tx records of the interrupted run.
    const prev = JSON.parse(fs.readFileSync(receiptsPath, 'utf8'));
    if (prev.contractAddress !== escrow) throw new Error('receipts belong to another contract');
    txs.push(...prev.transactions);
    deals.push(...prev.deals);
    const failed = prev.revertChecks.filter((c) => !c.pass);
    revertChecks.push(...prev.revertChecks.filter((c) => c.pass));
    out.balancesBefore = prev.balancesBefore;
    out.interruptedRun = {
      error: prev.error,
      discardedChecks: failed,
      explanation: 'The eth_call ran on a load-balanced RPC backend that had not yet imported the rejectDeliverable block, so it saw state DeliverableSubmitted and failed at the signature check. Reads and eth_calls are now pinned to the latest confirmed tx block; the check is re-run below at that block.'
    };
    const dA = deals.find((d) => d.label === 'A');
    A = { dealId: BigInt(dA.dealId), d: dA };
    sub1 = { hash: txs.find((t) => t.deal === 'A' && t.function === 'submitDeliverable').txHash };
    const rt = txs.find((t) => t.deal === 'A' && t.function === 'rejectDeliverable');
    rejTx = { hash: rt.txHash };
    lastBlock = BigInt(Math.max(...txs.map((t) => t.blockNumber)));
    rej = { reasonHash: dA.rejection.reasonHash, signature: dA.rejection.signature };
    const cur = await getDeal(A.dealId);
    if (STATE_LABELS[cur.state] !== 'Rejected') throw new Error(`Deal A is ${STATE_LABELS[cur.state]}, expected Rejected`);
    console.log(`Resuming Deal A (id ${dA.dealId}) from Rejected state`);
  }

  const pre = await balances();
  console.log('Balances now:', Object.fromEntries(Object.entries(pre).map(([k, v]) => [k, `${v.testUsdc} USDC / ${v.eth} ETH`])));
  const needed = RESUME ? 1_100_000n : TOTAL;
  if (BigInt(pre.buyer.testUsdcMicro) < needed) throw new Error(`Buyer needs >= ${formatUnits(needed, 6)} test-USDC`);

  // Seller sends 3 submitDeliverable txs + relays one settlement; top up gas if low.
  if (!RESUME && parseEther(pre.seller.eth) < 3_000_000_000_000_000n) {
    const amt = parseEther('0.005');
    const hash = await wallets.buyer.sendTransaction({ to: seller.address, value: amt });
    const rcpt = await client.waitForTransactionReceipt({ hash });
    txs.push({ deal: null, purpose: 'gas top-up for seller (0.005 Sepolia ETH)', function: 'transfer(ETH)', from: buyer.address, fromRole: 'buyer', to: seller.address, txHash: hash, blockNumber: Number(rcpt.blockNumber), gasUsed: Number(rcpt.gasUsed), status: rcpt.status, etherscanUrl: etherscanTx(hash) });
    if (rcpt.status !== 'success') throw new Error('gas top-up failed');
    console.log(`  topped up seller gas: ${hash}`);
  }
  if (!RESUME) out.balancesBefore = await balances();
  save();

  const allowance = await read({ address: TEST_USDC, abi: erc20Abi, functionName: 'allowance', args: [buyer.address, escrow] });
  if (allowance < needed) {
    await send('buyer', 'approve', [escrow, TOTAL], 'approve exactly 2.10 test-USDC for deals A, B, C', null, { address: TEST_USDC, contractAbi: erc20Abi });
  }

  const now = (await client.getBlock()).timestamp;
  const week = now + 7n * 86400n;

  // ---------------- Deal A: catch, redo, settle ----------------
  console.log('\nDeal A (catch -> redo -> full release)');
  const goodText = 'deliverable:PO-ALI-9021:cainiao-receipt:units=100';
  if (!RESUME) {
  A = await createDeal('A', 1_000_000n, week, 'PO-ALI-9021 testnet: 100 units conforming, 1.00 test-USDC');
  await mustRevert('A', 'settle before any deliverable', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(A.dealId, { sellerAmount: 1_000_000n, buyerRefund: 0n, wasmDigest: WASM, receiptsMerkleRoot: h('x'), wasmScoreBps: 10000, evalNonce: nonce() }, '0x' + '11'.repeat(65)) }, 'InvalidState');
  await mustRevert('A', 'submitDeliverable by non-seller (buyer)', { functionName: 'submitDeliverable', account: buyer.address, args: [A.dealId, h('x'), h('y')] }, 'NotSeller');

  const badText = 'deliverable:PO-ALI-9021:cainiao-receipt:units=80';
  A.d.badDeliverable = { text: badText, digest: h(badText), evidenceHash: h('evidence:PO-ALI-9021:rev1') };
  sub1 = await send('seller', 'submitDeliverable', [A.dealId, h(badText), h('evidence:PO-ALI-9021:rev1')], 'submit bad deliverable (80 units)', 'A');

  const reasonText = 'unit count 80 != 100';
  rej = await signReject(A.dealId, reasonText);
  const sellerRej = await signReject(A.dealId, reasonText, seller);
  await mustRevert('A', 'rejection signed by seller instead of arbiter', { functionName: 'rejectDeliverable', account: buyer.address, args: [A.dealId, rej.reasonHash, sellerRej.signature] }, 'BadSignature');
  rejTx = await send('buyer', 'rejectDeliverable', [A.dealId, rej.reasonHash, rej.signature], 'relay arbiter-signed rejection', 'A');
  A.d.rejection = { reasonText, reasonHash: rej.reasonHash, revision: rej.revision, digest: rej.digest, signature: rej.signature };
  }
  await mustRevert('A', 'settle while deliverable is rejected', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(A.dealId, { sellerAmount: 1_000_000n, buyerRefund: 0n, wasmDigest: WASM, receiptsMerkleRoot: h('x'), wasmScoreBps: 10000, evalNonce: nonce() }, '0x' + '11'.repeat(65)) }, 'InvalidState');

  A.d.goodDeliverable = { text: goodText, digest: h(goodText), evidenceHash: h('evidence:PO-ALI-9021:rev2') };
  const sub2 = await send('seller', 'submitDeliverable', [A.dealId, h(goodText), h('evidence:PO-ALI-9021:rev2')], 'resubmit corrected deliverable (100 units)', 'A');
  await mustRevert('A', 'replay old rejection signature against revision 2', { functionName: 'rejectDeliverable', account: buyer.address, args: [A.dealId, rej.reasonHash, rej.signature] }, 'BadSignature');

  const rootA = merkleRoot([A.d.createTx, sub1.hash, rejTx.hash, sub2.hash]);
  const pA = { sellerAmount: 1_000_000n, buyerRefund: 0n, wasmDigest: WASM, receiptsMerkleRoot: rootA.root, wasmScoreBps: 10000, evalNonce: nonce() };
  const sA = await signSettle(A.dealId, pA);
  const setA = await send('seller', 'settleWithAttestation', settleArgs(A.dealId, pA, sA.signature), 'relay arbiter attestation: full release 1.00 to seller', 'A');
  A.d.attestation = {
    sellerAmount: pA.sellerAmount.toString(), buyerRefund: '0', wasmDigest: WASM, receiptsMerkleRoot: rootA.root,
    receiptsMerkleRootInput: { description: 'sorted-pair keccak256 merkle over keccak256(txHash) of Deal A createDeal, submit rev1, reject, submit rev2', txHashes: [A.d.createTx, sub1.hash, rejTx.hash, sub2.hash], leaves: rootA.leaves },
    wasmScoreBps: 10000, evalNonce: pA.evalNonce, digest: sA.digest, signature: sA.signature, settleTx: setA.hash
  };
  const fA = await getDeal(A.dealId);
  A.d.finalState = STATE_LABELS[fA.state];
  A.d.revision = Number(fA.revision);
  if (A.d.finalState !== 'Settled' || fA.sellerPaid !== 1_000_000n) throw new Error('Deal A final state wrong');
  save();

  // ---------------- Deal B: partial split ----------------
  console.log('\nDeal B (0.80 seller / 0.20 refund)');
  const B = await createDeal('B', 1_000_000n, week, 'PO-ALI-9021-B testnet: 80/100 conforming, 1.00 test-USDC');
  await mustRevert('B', 'settle before deliverable', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, { sellerAmount: 800_000n, buyerRefund: 200_000n, wasmDigest: WASM, receiptsMerkleRoot: h('x'), wasmScoreBps: 8000, evalNonce: nonce() }, '0x' + '11'.repeat(65)) }, 'InvalidState');
  const bText = 'deliverable:PO-ALI-9021-B:cainiao-receipt:units=80-of-100';
  B.d.deliverable = { text: bText, digest: h(bText), evidenceHash: h('evidence:PO-ALI-9021-B:rev1') };
  await send('seller', 'submitDeliverable', [B.dealId, h(bText), h('evidence:PO-ALI-9021-B:rev1')], 'submit deliverable (80 of 100 units)', 'B');

  const aTxs = [A.d.createTx, sub1.hash, rejTx.hash, sub2.hash, setA.hash];
  const rootB = merkleRoot(aTxs);
  const pB = { sellerAmount: 800_000n, buyerRefund: 200_000n, wasmDigest: WASM, receiptsMerkleRoot: rootB.root, wasmScoreBps: 8000, evalNonce: nonce() };
  const sB = await signSettle(B.dealId, pB);
  const byBuyer = await signSettle(B.dealId, pB, buyer);
  const bySeller = await signSettle(B.dealId, pB, seller);
  await mustRevert('B', 'attestation signed by buyer', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pB, byBuyer.signature) }, 'BadSignature');
  await mustRevert('B', 'attestation signed by seller', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pB, bySeller.signature) }, 'BadSignature');
  await mustRevert('B', 'arbiter sig with tampered split (0.90/0.10)', { functionName: 'settleWithAttestation', account: seller.address, args: settleArgs(B.dealId, { ...pB, sellerAmount: 900_000n, buyerRefund: 100_000n }, sB.signature) }, 'BadSignature');
  await mustRevert('B', 'arbiter sig with tampered score (10000)', { functionName: 'settleWithAttestation', account: seller.address, args: settleArgs(B.dealId, { ...pB, wasmScoreBps: 10000 }, sB.signature) }, 'BadSignature');
  const shortSplit = { ...pB, buyerRefund: 100_000n };
  const shortSig = await signSettle(B.dealId, shortSplit);
  await mustRevert('B', 'split not summing to amount (0.80 + 0.10), validly signed', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, shortSplit, shortSig.signature) }, 'SplitMismatch');
  const overScore = { ...pB, wasmScoreBps: 10001 };
  await mustRevert('B', 'wasmScoreBps 10001, validly signed', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, overScore, (await signSettle(B.dealId, overScore)).signature) }, 'ScoreOutOfRange');
  await mustRevert('B', 'high-s malleated arbiter signature', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pB, malleate(sB.signature)) }, 'BadSignature');
  await mustRevert('B', '64-byte signature', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pB, sB.signature.slice(0, 130)) }, 'BadSignature');
  await mustRevert('B', 'reuse Deal A attestation (nonce already used)', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pA, sA.signature) }, 'NonceUsed');
  await mustRevert('B', 'timeout refund before deadline', { functionName: 'claimTimeoutRefund', account: buyer.address, args: [B.dealId] }, 'NotExpired');

  const setB = await send('buyer', 'settleWithAttestation', settleArgs(B.dealId, pB, sB.signature), 'relay arbiter attestation: 0.80 seller / 0.20 buyer refund', 'B');
  B.d.attestation = {
    sellerAmount: '800000', buyerRefund: '200000', wasmDigest: WASM, receiptsMerkleRoot: rootB.root,
    receiptsMerkleRootInput: { description: 'sorted-pair keccak256 merkle over keccak256(txHash) of all five Deal A escrow txs (create, submit rev1, reject, submit rev2, settle)', txHashes: aTxs, leaves: rootB.leaves },
    wasmScoreBps: 8000, evalNonce: pB.evalNonce, digest: sB.digest, signature: sB.signature, settleTx: setB.hash
  };
  await mustRevert('B', 'replay Deal B attestation after settlement', { functionName: 'settleWithAttestation', account: buyer.address, args: settleArgs(B.dealId, pB, sB.signature) }, 'NonceUsed');
  await mustRevert('B', 'timeout refund after settlement', { functionName: 'claimTimeoutRefund', account: buyer.address, args: [B.dealId] }, 'InvalidState');
  const fB = await getDeal(B.dealId);
  B.d.finalState = STATE_LABELS[fB.state];
  if (B.d.finalState !== 'SettledSplit' || fB.sellerPaid !== 800_000n || fB.buyerRefunded !== 200_000n) throw new Error('Deal B final state wrong');
  save();

  // ---------------- Deal C: timeout refund ----------------
  console.log('\nDeal C (timeout refund)');
  const nowC = (await client.getBlock()).timestamp;
  const C = await createDeal('C', 100_000n, nowC + 75n, 'timeout refund check: 0.10 test-USDC, ~75 s deadline');
  await mustRevert('C', 'timeout refund before deadline', { functionName: 'claimTimeoutRefund', account: buyer.address, args: [C.dealId] }, 'NotExpired');
  for (;;) {
    const ts = (await client.getBlock()).timestamp;
    if (ts > BigInt(C.d.deadline)) break;
    await new Promise((r) => setTimeout(r, 12_000));
  }
  await send('buyer', 'claimTimeoutRefund', [C.dealId], 'claim full refund after deadline', 'C');
  const fC = await getDeal(C.dealId);
  C.d.finalState = STATE_LABELS[fC.state];
  if (C.d.finalState !== 'ExpiredRefunded') throw new Error('Deal C final state wrong');

  // ---------------- Balances ----------------
  out.balancesAfter = await balances();
  const delta = (r) => BigInt(out.balancesAfter[r].testUsdcMicro) - BigInt(out.balancesBefore[r].testUsdcMicro);
  out.expectedUsdcDeltaMicro = { buyer: '-1800000', seller: '1800000', arbiter: '0', escrow: '0' };
  out.observedUsdcDeltaMicro = { buyer: delta('buyer').toString(), seller: delta('seller').toString(), arbiter: delta('arbiter').toString(), escrow: delta('escrow').toString() };
  out.balancesMatchExpected = Object.keys(out.expectedUsdcDeltaMicro).every((k) => out.expectedUsdcDeltaMicro[k] === out.observedUsdcDeltaMicro[k]);
  out.allTxSuccess = txs.every((t) => t.status === 'success');
  out.allRevertChecksPass = revertChecks.every((c) => c.pass);
  save();
  console.log('\nUSDC deltas (micro):', out.observedUsdcDeltaMicro, out.balancesMatchExpected ? 'MATCH' : 'MISMATCH');
  if (!out.balancesMatchExpected) throw new Error('Balance deltas do not match expectation');
  console.log(`Saved ${receiptsPath}`);
}

main().catch((err) => {
  out.error = String(err.shortMessage || err.message);
  save();
  console.error('RUN FAILED:', out.error);
  process.exit(1);
});
