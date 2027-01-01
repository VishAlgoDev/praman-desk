# Praman Desk

Praman Desk checks a payment before it is released. It compares a purchase order, an invoice and a delivery receipt, screens the counterparty against OFAC sanctions lists and company registries, inspects Solana transactions before an agent signs, and issues a signed memo.
Buyers: procurement and accounts-payable teams running trade escrow (our worked example is an Alibaba and Cainiao order), and developers of AI agents that hold wallets.

## Telegraph Season II, Part 2

Live app, no wallet and no API key: https://praman-desk-live.vercel.app

| Fact | Value | Where it is read |
|---|---|---|
| Production commit | `87ffa8a` (squash merge of PR #72), deployed as `dpl_FU33rySdMZ5L3hMjTpBzYuzxSMKP` with the local Vercel CLI and aliased to `praman-desk-live.vercel.app`. The demo video and captions are published as the `part2-demo-v1` release, so they do not depend on any deployment | repo, operator-held |
| CI on that commit | PR #72 run `53153280622` success before the squash merge; run `53142522849` on `5e88e20` success after one re-run for a transient `mempool.space` outage. The Actions deploy job stays green without deploying, because the repo has no `VERCEL_TOKEN` secret, so production is the local CLI build above | live, GitHub Actions |
| Active miners | 90 on Devnode: 89 isolated one-intent miners on `0x42e2...e5f1` plus `#6314` on `0x9802...4466`. Four were graded and rejected and four are queued, and neither group is counted | live, `devnode.../api/miners?limit=5000` |
| `#6314` praman-compliance-miner | active, 94 intents: 58 approved, 25 rejected, 11 inconclusive, 4 open warnings | live, `devnode.../api/miners/6314` |
| Wave 6 and wave 7 grades | wave 6 approved 12 of 12; wave 7 approved 5 of 6 (`#7962` 4/5, `#7963` 5/5, `#7964` 5/5, `#7966` 3/5, `#7967` 5/5) | Devnode |
| Fixed and re-graded, still rejected | `#7909` 2/5 on `c9027b4`, `#6797` 2/5 on `50592de`, `#7965` 1/5 on `c4e87ea`, `#7968` 1/5 on `032b85a`. Each was fixed, deployed and re-graded; none is being retried | Devnode |
| Queued and ungraded | `#7940` position 4, `#7931` position 8, `#7953` position 16, `#7954` position 17, all four with zero manifest warnings | Devnode |
| Evaluators | 3 prose-v2 WASM adapters `#3508`, `#3509`, `#3510` submitted, and the Space reports 7 v10 intents warm and 3 prose-v2 intents warm, with `prose_v2_errors` empty | live, `/health` |
| EvalPool | 759 eligible rows submitted, 737 on `0x9802...4466` and 22 on `0x497F...0109`; the live pool on `0x9802...4466` holds 16,800 rows at `18:26Z` (737 eligible, 65 admitted, 2 superseded, 15,668 in quarantine, 328 rejected), and 16,871 verified rows sit on disk | live, operator-held |
| Buyer side | 32 paid miner calls, `$0.30` spent, and one call through the official `@telegraphprotocol/telegraph-protocol-mcp@2.4.5` client to independent miner `6597` for `FX_NOW_EUR` | live, `/api/ledger` |
| Wallets, one team | `0x9802...4466` primary, `0x42e2...e5f1` Anjoman embedded, `0x497F...0109` secondary EvalPool | on-chain |
| Capability dossier | 24 distinct intents at or above a 0.70 epoch score, one live route each, all 24 answering HTTP 200 | [docs/part2-capability-dossier.md](docs/part2-capability-dossier.md), Devnode |

Two rules this page follows: a 1 of 5 is never rounded up, and a queued miner is never counted as active. The rejected miners and the queued miners are both named above.

Telegraph miner: Devnode **#6314** (`praman-compliance-miner`, 94 bonded intents) on the Sepolia Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`. Status: https://devnode.telegraphprotocol.com/api/miners/6314.
Registration evidence: tx `0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b`, block 12294906, `miner.yaml` at commit `83f1323b` (`evidence/miner-registration-live.json`). Devnode currently fetches `miner.yaml` at `dc0b237` (`yaml_hash` `d56cb476`), which is the copy its four warnings are read against.

Judge runbook: [JUDGE.md](JUDGE.md). Facts, sources and the grading ledger: [docs/part2-submission-facts.md](docs/part2-submission-facts.md). Draft of the final `/submit` comment: [docs/part2-submit-comment-final.md](docs/part2-submit-comment-final.md).

MCP server (39 tools, no key): https://praman-desk-live.vercel.app/api/mcp. Setup: [CONNECT_YOUR_AGENT.md](CONNECT_YOUR_AGENT.md).
Mining verification for Queensland sites: https://praman-desk-live.vercel.app/gold-rush.
Reproduce: `git clone https://github.com/VishAlgoDev/praman-desk.git && cd praman-desk && npm install && npm test`.
Part 2 walkthrough: [3m 00s recording](https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/praman-s2-part2.mp4) (71,605,186 bytes, 1080p) with [captions](https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/s2-part2.en.vtt). It is a release asset, not a deployment file, so it stays up when the site is redeployed.
Videos from the Part 1 build, not this submission: [1m 52s](https://praman-desk-live.vercel.app/praman-s2.mp4) and [5m 14s](https://praman-desk-live.vercel.app/praman-desk-walkthrough.mp4).
All on-chain activity is on Ethereum Sepolia and Solana Devnet with test tokens.

---

## What it does

| Desk or page | Customer | What it returns |
|---|---|---|
| [Trade assurance](https://praman-desk-live.vercel.app/desks#trade-assurance) | Buyers and suppliers with escrowed purchase orders | Release, split, hold or refund, based on the receipt. Example: PO-ALI-9021, 100 units billed, 80 delivered, $80,000 released and $20,000 refunded. |
| [Spend guard](https://praman-desk-live.vercel.app/desks#spend-guard) | Teams running AI agents with wallets | Allow or block a payment: sanctioned recipients, arithmetic mismatches, spend caps, Solana Token-2022 hazards, a compromised `@solana/web3.js` release. |
| [Gold Rush](https://praman-desk-live.vercel.app/gold-rush) | Mining companies and investors | A dossier for a Queensland mine or goldfield from Geological Survey of Queensland records, with sources, sanctions screen and downloadable JSON and Markdown reports. |
| [Settlement ledger](https://praman-desk-live.vercel.app/ledger) | Anyone auditing our Telegraph usage | 32 paid miner calls, `$0.30` spent, each with a transaction link. `/api/ledger` reports `totalPaidCalls: 32` and `totalSpentUsd: 0.30`, and keeps the 4 escrow purchases and 2 escrow resolutions in their own arrays rather than folding them into the paid-call count. |
| [Receipt verifier](https://praman-desk-live.vercel.app/verify?case=po-ali-9021) | Auditors | Recomputes a memo's SHA-256 digest and recovers the signer in the browser. |
| [Network service assurance](docs/STATSEEKER_SERVICE_ASSURANCE.md) | Enterprises and MSPs buying WAN circuits under SLAs (Statseeker #39-#44) | Which SLA credit claims are valid, partially valid or invalid and why, the recoverable credit per carrier, early warnings of failing circuits, and recovery order by revenue at risk. `GET /api/mission/statseeker-assurance?mode=full`. Telemetry is simulated in Statseeker API format. |
| [Commercial suites](https://praman-desk-live.vercel.app/desks#commercial-suites) | Telegraph partner use cases #01 to #58 | Runnable checks grouped by partner (Tencent, ByteDance, Visa, NVIDIA, StatSeeker, Ethereum, Alibaba). |

Checks used: a 651-byte WebAssembly comparator for line-item arithmetic (1,043 test vectors), US Treasury OFAC SDN and Non-SDN lists (20,000+ entries loaded at startup), GLEIF and ASIC company registries, SEC EDGAR, public EVM and Solana RPCs, and the Telegraph miner network for second opinions.

## Telegraph purchases and independent testing
- Intelligence bought from other teams' miners through Telegraph routing, with signal and receipt hashes: [docs/TELEGRAPH_RECEIPTS.md](docs/TELEGRAPH_RECEIPTS.md) (operator-run testnet purchases), plus an independent Sepolia EAS arbitration attestation (`verdict=2` on Miner `#6204` paid receipt `0x9c773db9` vs Queensland GSQ Site `494270`: tx [`0x452076ef`](https://sepolia.etherscan.io/tx/0x452076ef95aa997d7ebfab0e7e67e80dcd2787250092ebc397b7701e15c11290), UID [`0xd10232f8`](https://sepolia.easscan.org/attestation/view/0xd10232f891024919a8809492f304565621d5b10ae10223d0d3a985714f16f565), saved in `evidence/takar-eas-attestation.json`).
- Independent testers filed reproducible reports that we fixed: [#1](https://github.com/VishAlgoDev/praman-desk/issues/1) by epistemedeus (invoice reconciliation treated reference IDs as totals) and [#2](https://github.com/VishAlgoDev/praman-desk/issues/2) by investor567768 (four edge cases in vendor verification and wash-trading detection).
- Use-case coverage with measured live results: [docs/USE_CASE_COVERAGE.md](docs/USE_CASE_COVERAGE.md).

## Accuracy judge
`npm run verify:judge` probes every intent our manifests claim against the contract the Devnode publishes for that intent, and reports what came back: `PASS`, `THIN` (a declared field missing), `PARTIAL` (a scored field empty), `PENDING` (the probe could not complete here), `FAIL` (unreachable, refused input the spec declares, or an intent id the catalogue does not have) and `UNDECLARED` (the catalogue lists the intent but publishes no request or response field, so no probe can grade it).
Current run against a local server: 103 claimed-and-catalogued routes, 88 `PASS` with 88/88 declared field names and 88/88 scored fields, 10 `UNDECLARED`, 5 `PENDING` (model key absent on that host), 9 `FAIL`, all nine being wave-5 routes whose intent ids are not in the catalogue, and 0 `THIN` or `PARTIAL`.
What those runs fixed: SLA uptime now comes from the provider's own incident feed instead of being withheld, delivery-window reports the carrier's published transit standard as an estimate, sports-score reads the same ESPN scoreboard as game-result, and wash-trading withholds a share it did not measure instead of reporting 0. The next pass read the shapes a grader actually writes: code-patch now resolves a pull request, merge request or branch named before the repository as well as a URL, a branch resolves to its head commit, and a stated CI result is answered instead of refused; news-search answers all four declared fields with the publisher's own article URL in `sources` instead of an aggregator redirect; sports-score answers a league query such as `latest NBA score` from that league's own scoreboard. Details and the full outcome tables: [JUDGE.md](JUDGE.md). The arithmetic is pinned by `node scripts/test-judge-gap-routes.mjs` and `node scripts/test-graded-intent-shapes.mjs`.

## Real and simulated

- Real: sanctions and registry lookups, survey catalogue queries, hashing and signature checks, and every transaction linked in this repository.
- Simulated: the $100,000 PO-ALI-9021 order and its receipt (settled on-chain at 1.00 test-USDC scale), the spend-guard threat scenarios, and the $79,373 benchmark.
- Not audited: the escrow contracts. Use them on testnets only.

## Try it

```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" -d '{"scenario":"arithmetic_overcharge"}'
curl -s "https://praman-desk-live.vercel.app/api/verify/mine-dossier?siteNo=494270"
```

MCP configuration for Cursor, Claude Code or Minds:

```json
{ "mcpServers": { "praman-spend-guard": { "url": "https://praman-desk-live.vercel.app/api/mcp" } } }
```

Run locally without the hosted site:

```bash
npm run gate -- demo        # spend-guard demo
npm run alibaba:demo        # trade assurance, both outcomes
npm run solana:demo         # Solana pre-signature guard
npm run sdk:test            # JS, Solana and Python SDK tests
npm run comparator:test     # WASM comparator vectors
npm start                   # local site on http://127.0.0.1:3402
```

## On-chain records

| Item | Record |
|---|---|
| Miner #6314 pin | tx [`0xaa48078e...2d7c9b`](https://sepolia.etherscan.io/tx/0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b), block 12294906 (source of truth: `evidence/miner-registration-live.json`) |
| PramanEscrowV2 (current, three parties) | [`0x40959d8a...3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564). Deal A [`0x1547c044...`](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec): rejected at 80 units, resubmitted at 100, released in full. Deal B [`0xb83b6802...`](https://sepolia.etherscan.io/tx/0xb83b6802421d0df20b64088be369445f080d664ed85163b4ff5ce37030239f1e): 0.80 to the seller, 0.20 back to the buyer. Deal C [`0xf3b97221...`](https://sepolia.etherscan.io/tx/0xf3b9722127d5d280036d7eba686d15f78391c0da8c406c2b93f3ea4a2697df45): expired and refunded. Design: [`docs/PRAMAN_ESCROW_V2.md`](docs/PRAMAN_ESCROW_V2.md). |
| PramanEscrow v1 (single signer, superseded) | [`0x202f3a3a...342c`](https://sepolia.etherscan.io/address/0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c). PO-ALI-9021 split [`0xbfc22464...`](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99) and halt [`0xc69358c2...`](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0). `/api/trade-assurance/audit` still reports this address. |
| Takar dispute resolutions | [`0x28d3ff9c...`](https://sepolia.etherscan.io/tx/0x28d3ff9c941714af3f15ec1776dec0a218ba23f826359bea4636804035ea67de) and [`0x976d78bb...`](https://sepolia.etherscan.io/tx/0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13) |
| EAS attestation | [`0x33d85bed...`](https://sepolia.easscan.org/attestation/view/0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115) |
| Solana Devnet settlement (0.001 SOL, spend-guarded) | [`B4GkJP8Y...`](https://solscan.io/tx/B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q?cluster=devnet) |
| Contributor wallet | [`0x98021b20...4466`](https://sepolia.etherscan.io/address/0x98021b20Efdb7ae2C57366010a6E0fDE207b4466) |

## Benchmarks

**With and without Telegraph (simulated).** Five fixed scenarios (inverted FX rate, lapsed company LEI, lookalike domain, sub-cent arithmetic drift, sanctions name collision) carry $79,373 in total. An agent with no verification pays all five. Praman holds or rejects all five. Inputs and code: `benchmark/with-vs-without-telegraph.mjs`; report: [`docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md).

**Empirical run (24 tasks written by the Praman team).** Categories: sanctions, invoice arithmetic, CVE scores, ERC-20 supply, contract obligations, wash trading. Praman Desk answered 24 of 24 (median 82 ms). The raw paid Telegraph route (TxLens, ChainSight; $0.24 test-USDC) answered 20 of 24 (median 7,296 ms): it returned `CLEAR` for Rosoboronexport (SAN-01, a sanctions false negative), missed SAN-04, and abstained on two wash-trading tasks. A bare LLM (`gemini-3-flash-preview`) answered 19 of 24 (median 3,269 ms, 1 error; answers carried forward from the 2026-12-03 run, not a fresh run). 24 tasks is a small sample, the tasks were written by us, and arm C was developed against them. Data: `benchmark/empirical-results.json`; method, per-task misses and caveats: [`docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md). Reproduce: `TELEGRAPH_LIVE=1 npm run benchmark:empirical`.

`npm run verify:claims` checks six numbers against the artifact that produces each one: the benchmark results, the MCP tool count, the sanctions corpus size, the comparator test vectors, the `#6314` bonded intent count, and that no document points at the disabled host. It does not check every number on this page, and this page does not claim it does. Numbers outside those six are labelled live or operator-held in [`docs/part2-submission-facts.md`](docs/part2-submission-facts.md), which is the source of truth when a document disagrees with it. Every link is probed by `npm run verify:urls`, and the ledger of claims and their sources is [`docs/CLAIMS.md`](docs/CLAIMS.md).

## Integrations and examples

Each folder under `examples/` has a runnable script:
`alibaba-trade-assurance`, `minds-spend-guard` (two-agent workflow for Animoca Minds, skill `Praman_Spend_Guard`), `general-purpose-mind`, `tencent-visa-commercial` (Tencent Hunyuan checks, Visa Trusted Agent Protocol, OpenClaw/Hermes skill), `bytedance-creative-qa`, `virtuals-acp-commerce`, `coze-plugin`, `elizaos-spend-guard`, `coinbase-agentkit-guard`, `langchain-agent-guard`, `vercel-ai-sdk-guard`, `paysheet-consensus`, `fakewatch-shield`, `rugreceipt-screen`, `gold-rush-aggregator`, `gold-rush-evaluator`.
SDKs: `packages/praman-sdk` (JavaScript, Python, Solana) and `packages/praman-nat` (NVIDIA NeMo Agent Toolkit plugin, `pip install ./packages/praman-nat`).

Standalone apps built on the same miner, each with its own repository and Telegraph escrow receipt:
[praman-solana-guard](https://praman-solana-guard-live.vercel.app), [praman-creative-acp](https://praman-creative-acp-live.vercel.app), [praman-statseeker-sla](https://praman-statseeker-sla-live.vercel.app), [praman-p2p-assurance](https://praman-p2p-assurance-live.vercel.app), [praman-gold-rush-explorer](https://praman-gold-rush-explorer-live.vercel.app).

## Telegraph Season II tracks

- **Track 01, apps and agents:** this site, the two-agent Minds workflow, the Alibaba trade assurance desk, Gold Rush, and the MCP server.
- **Track 02, miners and providers:** Devnode miner #6314, 94 bonded intents pinned at `miner.yaml` commit `83f1323b` (tx `0xaa48078e...2d7c9b`, block 12294906). Grading moves per epoch, so read live counts at https://devnode.telegraphprotocol.com/api/miners/6314 rather than a pasted snapshot (94 intents, read on 2027-01-01 at 12:40 UTC: 58 approved, 25 rejected, 11 inconclusive). Intent catalogue and use-case registry: [`/api/mission/ecosystem-directory`](https://praman-desk-live.vercel.app/api/mission/ecosystem-directory), mapping use cases #01 to #58.
- **Track 03, evaluators:** a stateless batch sanctions evaluator (`POST /api/evaluator/sanctions-batch`), the 651-byte WASM comparator (1,043/1,043 test vectors), 759 eligible submitted EvalPool rows (737 on `0x9802...4466`, 22 on `0x497F...0109`), and **seven** LoRA-v2 `v10` WASM registrations on the `ec915083` foundation (all hosted at `karadakash1/praman-minicheck-v10` and warm at `karadakash1-praman-sanctions-evaluator.hf.space/<INTENT>_V10`): `#1279`-`#1283` (`SANCTIONS_SCREENING_MATCH`, `PURCHASE_ORDER_VERIFY`, `B2B_IDENTITY_ENRICHMENT`, `VULNERABILITY_TRIAGE`, `INVOICE_LEDGER_RECONCILE`, submitted on Anjoman before 16:00 UTC) plus `#1290` (`CONTRACT_OBLIGATION_AUDIT`, tx [`0x3aeb5a94`](https://sepolia.etherscan.io/tx/0x3aeb5a9420d607afa4c9eead51bac9c902c37e8ca01b2b639fdf6bd87db9757a)) and `#1291` (`DOCUMENT_AUTHENTICITY`, tx [`0xe095078b`](https://sepolia.etherscan.io/tx/0xe095078bc2352c15b1a77e28718f325e2e04a73d855c3bdfc967946b0b80b4b3)) registered on Sepolia Diamond post-cutoff. On Devnode `#1279`-`#1283` are `awaiting_seed_epoch`; no Praman champion is claimed.

Anjoman apps: [`praman-desk`](https://anjoman.ai/dashboard/apps/praman-desk) and [`praman-desk-2`](https://anjoman.ai/dashboard/apps/praman-desk-2).

## Further reading

[JUDGE.md](JUDGE.md) (10-minute runbook), [SUBMISSION_DOSSIER.md](SUBMISSION_DOSSIER.md) (submission summary), [COMMERCE.md](COMMERCE.md) (unit economics), [CONNECT_YOUR_AGENT.md](CONNECT_YOUR_AGENT.md) (agent setup), [CHANGELOG.md](CHANGELOG.md).
