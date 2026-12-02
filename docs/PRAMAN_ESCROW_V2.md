# PramanEscrowV2

PramanEscrowV2 is an ERC-20 escrow with three separate parties. The buyer funds a deal, the seller submits work, and an independent arbiter decides the outcome by signing messages. The contract refuses any deal where the arbiter is the buyer or the seller, which v1 (`contracts/PramanEscrow.sol`) allowed.

- Source: [`contracts/PramanEscrowV2.sol`](../contracts/PramanEscrowV2.sol), ABI: [`contracts/PramanEscrowV2.abi.json`](../contracts/PramanEscrowV2.abi.json)
- Deployed on Ethereum Sepolia: [`0x40959d8aaa644ea385d4fd4ab0da0258acce3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564) (block 12254525, solc 0.8.39, optimizer 200 runs, evmVersion paris)
- Deployment record: [`evidence/praman-escrow-v2-deployment.json`](../evidence/praman-escrow-v2-deployment.json)
- Live deal receipts: [`evidence/praman-escrow-v2-receipts.json`](../evidence/praman-escrow-v2-receipts.json)

## Roles

| Role | Who | What it can do |
|---|---|---|
| Buyer | `msg.sender` of `createDeal` | Funds the deal. Gets refunds. Can claim a full refund after the deadline if the deal is not settled. |
| Seller | set at creation | Submits deliverable digests (and resubmits after a rejection). Receives the seller share. |
| Arbiter | set at creation, must differ from buyer and seller | Signs rejections and settlements. Never needs to send a transaction or hold gas; anyone can relay its signatures. |

## Lifecycle

```
createDeal            -> Funded                 (pulls `amount` via transferFrom)
submitDeliverable     -> DeliverableSubmitted   (seller only, from Funded or Rejected; revision += 1)
rejectDeliverable     -> Rejected               (arbiter signature, relayed by anyone)
submitDeliverable     -> DeliverableSubmitted   (catch-and-redo loop)
settleWithAttestation -> Settled                (refund 0)
                       | SettledSplit           (both shares > 0)
                       | RejectedRefunded       (seller share 0)
claimTimeoutRefund    -> ExpiredRefunded        (after deadline, from Funded / DeliverableSubmitted / Rejected)
```

Rejection uses a signature rather than a direct arbiter call. That keeps the arbiter a pure signing key for every decision.

## Signed digests

Both signatures are EIP-191 `personal_sign` over 32 raw bytes: the contract verifies `ecrecover(keccak256("\x19Ethereum Signed Message:\n32" || digest), v, r, s)`. It requires a 65-byte `r || s || v` signature with `v` equal to 27 or 28 and `s` in the lower half of the curve order. In viem the arbiter signs with `account.signMessage({ message: { raw: digest } })`.

Settlement digest (also returned by the view `attestationDigest(dealId, sellerAmount, buyerRefund, wasmDigest, receiptsMerkleRoot, wasmScoreBps, evalNonce)`):

```
keccak256(abi.encode(
  block.chainid, address(escrow), dealId, deal.deliverableDigest,
  sellerAmount, buyerRefund, wasmDigest, receiptsMerkleRoot,
  uint16 wasmScoreBps, evalNonce))
```

`settleWithAttestation` checks, in this order: deal exists, `evalNonce` unused, state is `DeliverableSubmitted`, `sellerAmount + buyerRefund == amount`, `wasmScoreBps <= 10000`, and the signer equals `deal.arbiter`. It then marks the nonce used, records the result and pays out.

Rejection digest (also returned by the view `rejectionDigest(dealId, reasonHash)`):

```
keccak256(abi.encode(
  keccak256("PramanEscrowV2.Reject"), block.chainid, address(escrow),
  dealId, uint32 revision, deal.deliverableDigest, reasonHash))
```

The rejection covers the current revision, so it cannot be replayed against a later resubmission.

Off-chain mirrors of both digests are in [`scripts/praman-escrow-v2-lib.mjs`](../scripts/praman-escrow-v2-lib.mjs). The live run checked that they match the contract's views before every signature.

## Live run on Sepolia

Roles: buyer `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466`, seller `0x497FF1bE8cc0C95A7a14165A4999768C47fc0109`, arbiter `0x8755bAD0d7647ACdbFC0B5718564476F102B9624`. The arbiter address holds no ETH and sent no transactions. Token: Sepolia test-USDC `0xcc194e1a843B658526D0D5C431f670028582Ae17` (6 decimals). `wasmDigest` is `sha256(comparator/comparator.wasm)`.

- **Deal A (id 0), catch, redo, settle.** The buyer funded 1.00. The seller submitted `keccak256("deliverable:PO-ALI-9021:cainiao-receipt:units=80")`. The arbiter rejected it with `reasonHash = keccak256("unit count 80 != 100")`. The seller then resubmitted `...units=100`, and the arbiter signed a full release (1.00 / 0, score 10000). The seller relayed the settlement. Final state: `Settled`.
- **Deal B (id 1), partial split.** The buyer funded 1.00 and the seller submitted. The arbiter signed 0.80 to the seller and 0.20 back to the buyer, score 8000. The buyer relayed it. Final state: `SettledSplit`.
- **Deal C (id 2), timeout.** The buyer funded 0.10 with a deadline about 75 seconds out. After the deadline the buyer called `claimTimeoutRefund`. Final state: `ExpiredRefunded`.

`receiptsMerkleRoot` uses a sorted-pair keccak256 Merkle tree (OpenZeppelin `MerkleProof` convention). Each leaf is `keccak256(txHash bytes)`, leaves are sorted ascending, each parent is `keccak256(min(a,b) || max(a,b))`, and an odd last node moves up unchanged. Deal A's root covers its first four escrow txs (create, submit rev 1, reject, submit rev 2). Deal B's root covers all five Deal A escrow txs, including the settlement. The exact tx hashes and leaves are stored in the receipts file under `deals[].attestation.receiptsMerkleRootInput`.

Test-USDC deltas over the run: buyer -1.80, seller +1.80, arbiter 0, escrow 0. These match the expected values (A: +1.00 seller, B: +0.80 seller / +0.20 buyer, C: full refund).

Every transaction hash, block, sender and Etherscan link is in the receipts file. The 19 eth_call revert checks recorded there all passed, covering wrong signer, tampered split or score, high-s signature, 64-byte signature, split not summing, score above 10000, settle before deliverable, settle while rejected, replayed rejection, replayed attestation nonce, and timeout before deadline / after settlement. [`scripts/test-praman-escrow-v2.mjs`](../scripts/test-praman-escrow-v2.mjs) `--live` adds the `createDeal` input checks (buyer == seller, arbiter == buyer, arbiter == seller, zero address, zero amount, past deadline, non-token address).

The first run stopped after the rejection. An eth_call reached an RPC backend that had not yet imported the rejection block. The run was resumed from the on-chain state with reads pinned to the latest confirmed block. The discarded check is kept in the receipts file under `interruptedRun`.

## Scripts

```
node scripts/test-praman-escrow-v2.mjs          # offline: compile, digests, signatures, merkle
node scripts/test-praman-escrow-v2.mjs --live   # + eth_call checks against the deployed contract
node scripts/deploy-praman-escrow-v2.mjs        # compile, write ABI, deploy (skips if already deployed; --force)
node scripts/run-praman-escrow-v2-deals.mjs     # live deals A, B, C (needs 2.10 test-USDC)
```

No in-process EVM (`@ethereumjs/vm`, ganache, hardhat, anvil) is installed in this repo, so the contract was tested on Sepolia with eth_call simulation and live transactions.

## Known limitations

- The contract has not had an external audit. Use it on testnets only.
- The arbiter is trusted to sign the right split. The contract checks that the arbiter signed the split, but it does not check whether the split is fair.
- After the deadline, settlement and `claimTimeoutRefund` both stay open, and whichever is mined first wins. A seller holding a valid attestation should relay it before the deadline.
- The settlement digest binds `deliverableDigest`, not the revision number. If the seller resubmits the same digest after a rejection, an unused attestation the arbiter signed earlier for that digest stays valid.
- The contract supports standard ERC-20 tokens only. It rejects fee-on-transfer tokens at funding (received amount must equal `amount`). Rebasing or blocklisting tokens could still strand funds: if the token blocks transfers to the seller, settlement reverts and the buyer must wait for the deadline.
- There is no admin, pause or upgrade path. A deployed contract cannot be changed.
