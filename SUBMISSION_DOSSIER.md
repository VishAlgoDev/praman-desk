# Praman Desk: Telegraph Season II submission

Praman Desk checks a payment before it is released: purchase order against invoice and delivery receipt, counterparty against sanctions lists and company registries, and Solana transactions before an agent signs. It then returns a signed memo.

## Links

| | |
|---|---|
| Live app | https://praman-desk.vercel.app (no wallet or API key) |
| Repository | https://github.com/VishAlgoDev/praman-desk |
| Walkthrough videos | [85 s](https://praman-desk.vercel.app/praman-s2.mp4), [3 min 59 s](https://praman-desk.vercel.app/praman-desk-walkthrough.mp4) |
| MCP server | https://praman-desk.vercel.app/api/mcp (29 tools, no key) |
| Judge runbook | [JUDGE.md](JUDGE.md) |
| X post | https://x.com/vishal_karad/status/2125698555092553987 |
| Contact | Vishal Karad, GitHub `VishAlgoDev`, X `@vishal_karad`, `vishalkarad98@gmail.com` |
| Contributor wallet | `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` |

## Tracks

**Track 01, apps and agents.** A web app with six desks (disposition board, trade assurance, spend guard, settlement ledger, mining registry, procurement checks), a Gold Rush mining verification page, a two-agent workflow for Animoca Minds (skill `Praman_Spend_Guard`), and a keyless MCP server. Customers: procurement and accounts-payable teams, and builders of AI agents that hold wallets.

**Track 02, miners and providers.** Devnode miner **#6314** (`praman-compliance-miner`), 94 bonded intents, registered on the Sepolia Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`. Latest pin: tx `0x5ecbe77b44f2b9661c51992c361c5243672b4695b847523260c2f3f9d81a07ce`, block 12264839, `miner.yaml` at commit `6f59dd5`.yaml` at commit `3d41665`. Live status: https://devnode.telegraphprotocol.com/api/miners/6314. Record: `evidence/miner-registration-live.json`.

**Track 03, evaluators.** A batch sanctions evaluator (`POST /api/evaluator/sanctions-batch`), a 651-byte WebAssembly arithmetic comparator (1,043 test vectors, `npm run comparator:test`), and signed EvalPool ground-truth pairs (receipts in `evidence/*evalpool-receipts.json`). Our MiniCheck LoRA adapter registrations (#295 to #300, #302, #322) were rejected by Devnode and have no active champion.

## What a customer gets

- **Trade assurance.** PO-ALI-9021 is a simulated $100,000 order: 100 units billed, 80 accepted at the Port of Los Angeles (receipt CN-LAX-88201). Praman holds the full payment, then releases $80,000 to the supplier and refunds $20,000. The decision is signed and settled on Sepolia at 1.00 test-USDC scale.
- **Spend guard.** For an agent about to pay, it blocks sanctioned recipients, arithmetic mismatches, spend-cap overruns, Solana Token-2022 PermanentDelegate and TransferHook hazards, and a compromised `@solana/web3.js` release.
- **Gold Rush.** For a Queensland mine or goldfield, it returns a dossier from Geological Survey of Queensland records and open survey catalogues, a sanctions screen, source links and JSON and Markdown reports. Unknown sites return "unverified" with a confidence of 0.2.
- **Receipts.** Every memo can be re-hashed and its signer recovered in the browser at `/verify`.

## Evidence

| Item | Record |
|---|---|
| Telegraph usage | `/api/ledger`: 32 Sepolia entries, 30 paid miner calls at $0.01 plus 2 escrow settlements, 15 miners, $0.30 total |
| PramanEscrowV2 (three-party) | `0x40959d8aaa644ea385d4fd4ab0da0258acce3564`; deals A, B, C in `evidence/praman-escrow-v2-receipts.json`; Deal A settlement `0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec` |
| PramanEscrow v1 (superseded) | `0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c`; split `0xbfc22464…6e99`, halt `0xc69358c2…28e0` |
| Takar dispute resolutions | `0x28d3ff9c941714af3f15ec1776dec0a218ba23f826359bea4636804035ea67de` (block 12200597), `0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13` (block 12200598) |
| EAS attestation | `0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115` (Sepolia, block 12183759) |
| Solana Devnet | spend-guarded 0.001 SOL settlement `B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q` |
| Standalone apps | [praman-solana-guard](https://praman-solana-guard.vercel.app), [praman-creative-acp](https://praman-creative-acp.vercel.app), [praman-statseeker-sla](https://praman-statseeker-sla.vercel.app), [praman-p2p-assurance](https://praman-p2p-assurance.vercel.app), [praman-gold-rush-explorer](https://praman-gold-rush-explorer.vercel.app) |

## Results

- **Simulated comparison (`npm run benchmark`).** Five fixed scenarios carry $79,373. With no verification all five are paid. Praman holds or rejects all five. These are scenario inputs, not recorded losses.
- **Empirical run (24 tasks written by the Praman team).** Praman Desk 24 of 24 (median 95 ms). Bare LLM `gemini-3-flash-preview` 18 of 24 (median 3,082 ms). Raw paid Telegraph miner responses 0 of 24 (median 2,729 ms, $0.24 test-USDC). Data: `benchmark/empirical-results.json`.

## Commercial model

Unit prices are published at [/api/business](https://praman-desk.vercel.app/api/business): $0.05 for a trade assurance clearing, $0.01 for a spend-guard check or a Telegraph miner ask, $0.02 for a creative QA audit. The SDK and WASM comparator run locally for free. Praman never holds funds or keys; escrow contracts hold test tokens only. Details: [COMMERCE.md](COMMERCE.md).

## Reproduce

```bash
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk && npm install
npm test                  # full suite, no keys
npm run comparator:test   # 1,043 WASM vectors
npm run alibaba:demo      # both trade assurance outcomes
npm run solana:demo       # Solana pre-signature guard
```

Developer tools: JavaScript, Python and Solana SDKs in `packages/praman-sdk`, the NVIDIA NeMo Agent Toolkit plugin in `packages/praman-nat`, and agent integrations in `examples/` (Minds, ElizaOS, LangChain, Coinbase AgentKit, Vercel AI SDK, Virtuals ACP, Coze).

## Limits

- Everything on-chain is Sepolia or Solana Devnet with test tokens. The escrow contracts are unaudited.
- PO-ALI-9021 and the spend-guard scenarios are simulated. Sanctions, registry and survey lookups are live.
- `/api/trade-assurance/audit` is a dry run and still reports the superseded v1 escrow address.
- Gold Rush has full dossiers for Mount Morgan (494270), Tyrconnel (43836), Charters Towers, Palmer River and Ravenswood. Other sites return public survey matches only, marked as not reconciled.
