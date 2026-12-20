# Judge runbook (10 minutes, no wallet, no API key)

Live site: https://praman-desk-live.vercel.app. Repo: https://github.com/VishAlgoDev/praman-desk.

Commands use `curl` in a bash-style shell. On Windows PowerShell, call `curl.exe` and read JSON bodies from a file: `curl.exe -s -X POST <url> -H "Content-Type: application/json" --data-binary "@body.json"`.

All amounts on-chain are test USDC on Ethereum Sepolia or Solana Devnet. The $100,000 purchase order PO-ALI-9021 is a simulated business scenario; its settlement is real but runs at 1.00 test-USDC scale.

## 1. Click through (3 minutes)

| Page | What to do | What you should see |
|---|---|---|
| [/](https://praman-desk-live.vercel.app/) | Click the three memo tabs (PO-ALI-9021, Shortfall Halt, Token-2022 Halt). | A signed memo for each case. "Verify the signature" opens the in-browser verifier. |
| [/desks](https://praman-desk-live.vercel.app/desks) | Open Trade Assurance and run each case A to E. Open Spend Guard and run a preset. | A release, split, hold or refund verdict, with a printable certificate. |
| [/gold-rush](https://praman-desk-live.vercel.app/gold-rush) | Click Mount Morgan, then Kidston Gold Mine, then Unknown site 999999. | Mount Morgan: Verified. Kidston: public survey match, not reconciled. 999999: Unverified. Each result has a JSON and Markdown download. |
| [/ledger](https://praman-desk-live.vercel.app/ledger) | Filter by `contradicted`. | 32 Sepolia entries (30 paid miner calls, 2 escrow settlements) with Etherscan links. |
| [/verify?case=po-ali-9021](https://praman-desk-live.vercel.app/verify?case=po-ali-9021) | Edit one character in the memo, then click "Recompute SHA-256 & Verify Signer". | Verification fails. Restore the character and it passes. |

## 2. API checks (4 minutes)

Each command below was run against the live site on 2026-12-03 and returned the output shown.

**Service health and miner identity**
```bash
curl -s https://praman-desk-live.vercel.app/api/health
```
Expected: `"ok": true`, `"minerId": 6314`, `"wasmLoaded": true`, `sdnEntriesLoaded` above 20,000.

**Trade assurance, delivery matches (dry run, no funds move)**
```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/trade-assurance/audit \
  -H "Content-Type: application/json" \
  -d '{"scenario":"alibaba_reconciled","poNumber":"PO-ALI-9021","pierPassReceiptId":"CN-LAX-88201","disputeResolutionAuthorized":true,"reconciledDisbursementUsdc":80000}'
```
Expected: `"status": "APPROVED"`, `"verdict": "CLEAR_FOR_PAYMENT"`, $80,000 to the supplier.

**Trade assurance, 100 units billed but 80 delivered**
```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/trade-assurance/audit \
  -H "Content-Type: application/json" \
  -d '{"scenario":"alibaba_trade","poNumber":"PO-ALI-9021","pierPassReceiptId":"CN-LAX-88201"}'
```
Expected: `"status": "HALTED"`, `"verdict": "HALT_AND_FREEZE"`, headline "$20,000 SHORTFALL BLOCKED".

**Agent spend guard: sanctioned recipient, arithmetic mismatch, clean payout**
```bash
for s in phishing_sanctions arithmetic_overcharge compliant_payout; do
  curl -s -X POST https://praman-desk-live.vercel.app/api/spend-guard/evaluate \
    -H "Content-Type: application/json" -d "{\"scenario\":\"$s\"}" | grep -E '^  "(status|verdict)"'
done
```
Expected: `HALTED` / `HALT_AND_FREEZE` (address matches the Lazarus Group OFAC entry), `HALTED` (stated $450.00 against computed $350.00), then `APPROVED` / `APPROVED_FOR_PAYMENT`.

**Mining verification: a known mine and an unknown site**
```bash
curl -s "https://praman-desk-live.vercel.app/api/verify/mine-dossier?siteNo=494270" | grep -E '^  "(verdict|siteName)"'
curl -s "https://praman-desk-live.vercel.app/api/verify/mine-dossier?siteNo=999999" | grep -E '^  "(verdict|confidence)"'
```
Expected: `PRAMAN_VERIFIED` for Mount Morgan Mine, and `UNVERIFIED_PROSPECT` with confidence 0.2 for 999999.

**Agent output check (Tencent #01/#03)**
```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/agent/verify-output \
  -H "Content-Type: application/json" \
  -d '{"vendor":"Siemens AG","agentOutput":"4 units at USD 6.25 each; tax USD 0.00; total USD 30.00","claimedTotal":30.00,"expectedTotal":25.00}' | grep -E '"(verdict|financialExposurePreventedUsd)"'
```
Expected: `"verdict": "NO_GO"` and `"financialExposurePreventedUsd": 5`.

**MCP server (29 tools, no key)**
```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -o '"name":"[a-z_]*"' | head -5
```
Expected: the first tool is `verify_counterparty`. The full list has 29 tools.

**Live data feed**
```bash
curl -s "https://praman-desk-live.vercel.app/api/miner/gas-price?chain=ethereum" | grep -E '"(gas_gwei|verdict)"'
```
Expected: the current Ethereum base fee in gwei.

## 3. On-chain records (2 minutes)

- Miner #6314 is active on the Sepolia Diamond [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b). Latest pin: tx [`0xaa48078e…2d7c9b`](https://sepolia.etherscan.io/tx/0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b), block 12294906, pointing at `miner.yaml` in commit `83f1323b` (current values: `evidence/miner-registration-live.json`). Status: <https://devnode.telegraphprotocol.com/api/miners/6314> (94 bonded intents).
- PramanEscrowV2 (current, three-party) [`0x40959d8a…3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564). Deal A settlement: [`0x1547c044…4cec`](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec). Receipts: `evidence/praman-escrow-v2-receipts.json`. The contract is unaudited.
- PramanEscrow v1 (superseded). The PO-ALI-9021 split (0.80 to the seller, 0.20 refunded): [`0xbfc22464…6e99`](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99). The halt and refund: [`0xc69358c2…28e0`](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0). Note that `/api/trade-assurance/audit` still reports the v1 contract address.
- Takar dispute resolutions signed by our contributor wallet: [`0x28d3ff9c…67ea`](https://sepolia.etherscan.io/tx/0x28d3ff9c941714af3f15ec1776dec0a218ba23f826359bea4636804035ea67de) (block 12200597) and [`0x976d78bb…7f13`](https://sepolia.etherscan.io/tx/0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13) (block 12200598).
- Solana Devnet spend-guarded settlement of 0.001 SOL: [`B4GkJP8Y…33Q`](https://solscan.io/tx/B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q?cluster=devnet).

## 4. Run it locally (optional)

```bash
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk
npm install
npm test                  # full suite, no keys needed
npm run verify:claims     # every number in these docs re-derived from its artifact
npm run verify:urls       # every vercel.app link in these docs answers
npm run comparator:test   # 1,043 WASM test vectors
npm run benchmark         # simulated with/without comparison, $79,373 across 5 scenarios
npm start                 # serves the site on http://127.0.0.1:3402
```

Claim sources are listed in [`docs/CLAIMS.md`](docs/CLAIMS.md), including the known deltas we chose not to hide.

## Corrections made after internal audit

<!-- claims-ignore:start -->
- Earlier drafts reported the raw Telegraph arm at 0/24. That figure came from an extractor bug: it read the answer at the top level of the Devnode response instead of inside `result`. The current run scores 20/24, and every per-task answer is in `benchmark/empirical-results.json`.
- Bonded intent counts of 35 and HTTP route counts of 66 were stale. Devnode #6314 registers 94 bonded intents, and `/api/business` serves 99 HTTP routes.
- Some docs said 18 MCP tools. The server exposes 29.
- The sanctions corpus was cited as 19,629 (SDN only). The bundled snapshot holds 20,022, including non-SDN and CMIC entries. The runtime also refreshes from treasury.gov at boot, so `/api/health` can report a slightly larger number than the snapshot; the snapshot is the pinned artifact, the endpoint is what is loaded.
- Earlier drafts used `praman-desk.vercel.app` as the primary host. Vercel disabled that deployment; the working host is `praman-desk-live.vercel.app`.
<!-- claims-ignore:end -->

`npm run verify:claims` and `npm run verify:urls` now fail the build if any of these drift again.

## What is real and what is simulated

- Real: sanctions screening against the OFAC lists loaded at startup, GLEIF and ASIC company lookups, GSQ survey catalogue queries, SHA-256 and signature checks, every Sepolia and Devnet transaction linked above, and the 30 paid Telegraph miner calls in the ledger.
- Simulated: the $100,000 PO-ALI-9021 order and its delivery receipt, the five spend-guard threat scenarios, and the $79,373 benchmark (fixed scenario inputs, not recorded losses).
- Testnet only: no mainnet funds are used anywhere.
