# Judge 90-Second Verification Runbook (Zero Wallets · Zero API Keys)

Everything below runs with **zero API keys**, **zero `.env` configuration**, and **zero wallet extensions**.

---

## 1. Three Live HTTP Checks (`https://praman-desk.vercel.app`)

### A. Alibaba & Cainiao Trade Assurance Escrow Audit (PO-ALI-9021)
Verifies deterministic 651-byte WASM arithmetic reconciliation (80 conforming units vs 100 billed = -$20,000 shortfall halt vs $80k / $20k split, modeled on the superseded single-signer PramanEscrow v1 on Sepolia):
```bash
curl -s -X POST https://praman-desk.vercel.app/api/trade-assurance/audit \
  -H "Content-Type: application/json" \
  -d '{"scenario":"alibaba_reconciled","poNumber":"PO-ALI-9021","pierPassReceiptId":"CN-LAX-88201","disputeResolutionAuthorized":true,"reconciledDisbursementUsdc":80000}'
```
Expected: `"status": "APPROVED"`. The `"settlementContract"` field still returns the v1 address `0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c` (superseded). This endpoint has not moved to PramanEscrowV2 (see section 4).

### B. Fail-Closed Mining Registry (`494270` Verified vs `999999` Unverified)
```bash
curl -s "https://praman-desk.vercel.app/api/verify/mine-dossier?siteNo=494270"
curl -s "https://praman-desk.vercel.app/api/verify/mine-dossier?siteNo=999999"
```
Expected: `494270` returns `"verdict": "PRAMAN_VERIFIED"`, `"wasmScoreBps": 10000`; unknown `999999` fails closed with `"verified": false`, `"verdict": "UNVERIFIED_PROSPECT"`, `"confidence": 0.2`.

### C. Agent Output Hallucination Gate (Tencent #01/#03 Verifier)
```bash
curl -s -X POST https://praman-desk.vercel.app/api/agent/verify-output \
  -H "Content-Type: application/json" \
  -d '{"vendor":"Siemens AG","agentOutput":"4 units at USD 6.25 each; tax USD 0.00; total USD 30.00","claimedTotal":30.00,"expectedTotal":25.00}'
```
Expected: `"verdict": "NO_GO"`, `"financialExposurePreventedUsd": 5`.

### D. Commercial Suites workbench + Miner catalog smoke (`#01–#58`, `#6314`)
```bash
curl -s "https://praman-desk.vercel.app/api/mission/ecosystem-directory" | head -c 400
curl -s "https://praman-desk.vercel.app/api/miner/gas-price?chain=ethereum"
curl -s -X POST "https://praman-desk.vercel.app/api/mission/nvidia-eval-economics" -H "Content-Type: application/json" -d '{}'
```
Expected: ecosystem directory lists mission routes; gas-price returns Gwei telemetry; NVIDIA economics includes `baselineSource` of `devnode_live` or `fallback_static` (never silent success on empty payloads).

Open [`/desks#commercial-suites`](https://praman-desk.vercel.app/desks#commercial-suites) and run one live check per partner filter.

---

## 2. Three Local Zero-Key Test Commands (~15 Seconds)

```bash
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk
npm install

npm run comparator:test   # 1,043/1,043 bit-exact WASM vectors
npm run sdk:test          # JS + Solana Token-2022 TLV + Devnet + Python SDK suites
npm run mcp:test          # 27 integration tests across 29 keyless MCP tools
```

---

## 3. Verifiable On-Chain Roots (No Wallet Required)

- **PramanEscrow v1, single-signer, superseded (`PramanEscrow.sol` on Ethereum Sepolia):** [`0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c`](https://sepolia.etherscan.io/address/0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c)
  - **Deal #0 (`PO-ALI-9021` `settleSplit`, `1.00 TEST_USDC` -> `0.80` seller / `0.20` buyer refund, `8000 bps`):** Block `12227282` — [`0xbfc22464...50e6e99`](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99)
  - **Deal #1 (`PO-ALI-9021-HALT` `haltAndRefund`, `0.50 TEST_USDC` full buyer refund):** Block `12227285` — [`0xc69358c2...7d428e0`](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0)
- **Telegraph Diamond Miner Node (canonical Devnode `#6314`):** On [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b) (`tx 0x79aa02c0...fe1c` Block `12263180`) · live status [`/api/miners/6314`](https://devnode.telegraphprotocol.com/api/miners/6314) (`88` bonded / `90` YAML `supported_intents` across `99` endpoints in `miner.yaml`).
- **5 Standalone Split Apps (GitHub + Live Vercel + Live Telegraph Anjoman Escrow Receipts `/api/telegraph-receipts`):**
  - [`praman-solana-guard`](https://github.com/VishAlgoDev/praman-solana-guard) · [praman-solana-guard.vercel.app](https://praman-solana-guard.vercel.app)
  - [`praman-creative-acp`](https://github.com/VishAlgoDev/praman-creative-acp) · [praman-creative-acp.vercel.app](https://praman-creative-acp.vercel.app)
  - [`praman-statseeker-sla`](https://github.com/VishAlgoDev/praman-statseeker-sla) · [praman-statseeker-sla.vercel.app](https://praman-statseeker-sla.vercel.app)
  - [`praman-p2p-assurance`](https://github.com/VishAlgoDev/praman-p2p-assurance) · [praman-p2p-assurance.vercel.app](https://praman-p2p-assurance.vercel.app)
  - [`praman-gold-rush-explorer`](https://github.com/VishAlgoDev/praman-gold-rush-explorer) · [praman-gold-rush-explorer.vercel.app](https://praman-gold-rush-explorer.vercel.app)
- **Track 03 Evaluators (`388` signed EvalPool pairs + `651B` local WASM circuit breaker):** `388` PR #229 pairs accepted across `38` intents (latest receipts in `evidence/track3-uncovered-12-evalpool-receipts.json`), plus MiniCheck LoRA-v2 submissions (`RegIDs #295-#300, #302, #322`, currently `rejected` / `0` active `/api/wasm` champions on Devnode).
- **Solana Devnet Spend-Guarded Settlement (`0.001 SOL`):** [`B4GkJP8Y...`](https://solscan.io/tx/B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q?cluster=devnet)
- **In-Browser EIP-191 + WebCrypto SHA-256 Tamper Test:** [`https://praman-desk.vercel.app/verify?case=po-ali-9021`](https://praman-desk.vercel.app/verify?case=po-ali-9021) (edit any character in the memo box and click *Recompute SHA-256 & Verify Signer* to confirm deterministic failure).

---

## 4. PramanEscrowV2, Empirical Benchmark & praman-nat

- **Escrow:** `PramanEscrowV2` on Ethereum Sepolia at [`0x40959d8aaa644ea385d4fd4ab0da0258acce3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564). Buyer, seller, and arbiter are three separate wallets. The arbiter signs and never sends a transaction. Deployment tx: [`0xc5b2dd44...`](https://sepolia.etherscan.io/tx/0xc5b2dd441908d75a2673d3ea1fbbf0f5832441cc3221f00fa9c41913db395822).
- **Deal A (reject, redo, release):** [settlement tx `0x1547c044...`](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec). Full release of 1.00 test-USDC to the seller.
- **Deal B (split):** [settlement tx `0xb83b6802...`](https://sepolia.etherscan.io/tx/0xb83b6802421d0df20b64088be369445f080d664ed85163b4ff5ce37030239f1e). 0.80 to the seller and 0.20 refunded to the buyer.
- **Deal C (timeout):** [refund tx `0xf3b97221...`](https://sepolia.etherscan.io/tx/0xf3b9722127d5d280036d7eba686d15f78391c0da8c406c2b93f3ea4a2697df45). Full 0.10 test-USDC refund after the deadline. All 19 recorded eth_call revert checks passed. The contract has not been audited. Use it on testnets only.
- **Receipts and design:** [`evidence/praman-escrow-v2-receipts.json`](evidence/praman-escrow-v2-receipts.json) and [`docs/PRAMAN_ESCROW_V2.md`](docs/PRAMAN_ESCROW_V2.md). Offline checks: `node scripts/test-praman-escrow-v2.mjs`.
- **Empirical benchmark:** 24 fixed ground-truth tasks (`docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`). **Arm C (Praman Desk)** answered `24/24` (`100%`) at `95 ms` median latency (`0` errors); **Arm A (Bare LLM `gemini/gemini-3-flash-preview`)** answered `18/24` (`75%`) at `3,082.5 ms` median latency (`2` errors); **Arm B (Raw Telegraph Devnode paid)** answered `0/24` (`0%`) at `2,729 ms` median latency (`$0.24 TEST_USDC`). Reproduce: `TELEGRAPH_LIVE=1 npm run benchmark:empirical`.
- **praman-nat:** installable NVIDIA NeMo Agent Toolkit plugin with client-side spend caps and `praman_check`. Install with `pip install ./packages/praman-nat` ([package README](packages/praman-nat/README.md)).

## Honest Scope Notice
On-chain contract settlements run on **Ethereum Sepolia (`TEST_USDC`)** and **Solana Devnet**. Commercial `$100,000` PO examples (`PO-ALI-9021`) model enterprise arithmetic at `1.00 TEST_USDC` testnet settlement scale; real entity screening (`20,022` US Treasury OFAC SDN & Consolidated Non-SDN/CMIC records, `7,311` EU Consolidated and UN Security Council records, GLEIF, SEC EDGAR, ECB, public RPCs) runs live against production registries.
