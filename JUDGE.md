# Judge runbook (10 minutes, no wallet, no API key)

Live site: https://praman-desk-live.vercel.app. Repo: https://github.com/VishAlgoDev/praman-desk.
Production commit `87ffa8a`, deployment `dpl_FU33rySdMZ5L3hMjTpBzYuzxSMKP`, built with the local Vercel CLI because the repo has no `VERCEL_TOKEN` secret.
Part 2 walkthrough: [3m 00s recording](https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/praman-s2-part2.mp4), a release asset rather than a deployment file, with [captions](https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/s2-part2.en.vtt).
Capability dossier, 24 distinct intents with one live route each: [docs/part2-capability-dossier.md](docs/part2-capability-dossier.md).

Commands use `curl` in a bash-style shell. On Windows PowerShell, call `curl.exe` and read JSON bodies from a file: `curl.exe -s -X POST <url> -H "Content-Type: application/json" --data-binary "@body.json"`.

All amounts on-chain are test USDC on Ethereum Sepolia or Solana Devnet. The $100,000 purchase order PO-ALI-9021 is a simulated business scenario; its settlement is real but runs at 1.00 test-USDC scale.

## 1. Click through (3 minutes)

| Page | What to do | What you should see |
|---|---|---|
| [/](https://praman-desk-live.vercel.app/) | Click the three memo tabs (PO-ALI-9021, Shortfall Halt, Token-2022 Halt). | A signed memo for each case. "Verify the signature" opens the in-browser verifier. |
| [/desks](https://praman-desk-live.vercel.app/desks) | Open Trade Assurance and run each case A to E. Open Spend Guard and run a preset. | A release, split, hold or refund verdict, with a printable certificate. |
| [/gold-rush](https://praman-desk-live.vercel.app/gold-rush) | Click Mount Morgan, then Kidston Gold Mine, then Unknown site 999999. | Mount Morgan: Verified. Kidston: public survey match, not reconciled. 999999: Unverified. Each result has a JSON and Markdown download. |
| [/ledger](https://praman-desk-live.vercel.app/ledger) | Filter by `contradicted`. | 32 paid miner calls, `$0.30` spent, with Etherscan links. `/api/ledger` answers `totalPaidCalls: 32` and `totalSpentUsd: 0.30`, and lists the 4 escrow purchases and 2 escrow resolutions in their own arrays rather than counting them as paid calls. |
| [/verify?case=po-ali-9021](https://praman-desk-live.vercel.app/verify?case=po-ali-9021) | Edit one character in the memo, then click "Recompute SHA-256 & Verify Signer". | Verification fails. Restore the character and it passes. |

## 2. API checks (4 minutes)

Each command below was run against the live site on 2026-12-03 and returned the output shown.

**Service health and miner identity**
```bash
curl -s https://praman-desk-live.vercel.app/api/health
```
Expected: `"ok": true`, `"minerId": 6314`, `"wasmLoaded": true`, `"sdnEntriesLoaded": 20028`, `"sdnEvmAddressesLoaded": 127`. The loaded count moves by a few records a day as OFAC republishes lists, so read it as above 20,000.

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

**MCP server (39 tools, no key)**
```bash
curl -s -X POST https://praman-desk-live.vercel.app/api/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -o '"name":"[a-z_]*"' | head -5
```
Expected: the first tool is `verify_counterparty`. The full list has 39 tools.

**Live data feed**
```bash
curl -s "https://praman-desk-live.vercel.app/api/miner/gas-price?chain=ethereum" | grep -E '"(gas_gwei|verdict)"'
```
Expected: the current Ethereum base fee in gwei.

## 3. Accuracy judge (1 minute)

The judge checks every intent our manifests claim against the contract the Devnode publishes for it.

```bash
npm run verify:judge                                        # against the live app
node scripts/verify-judge.mjs --live http://127.0.0.1:3402  # against a local server, mid-development
```

It sends each claimed route the parameters the spec declares, then reads the reply against the declared response fields. Six outcomes, and only one of them is a defect:

| Outcome | Meaning |
|---|---|
| `PASS` | Every declared field is present and every scored field carries a value. |
| `THIN` | The route answered but left a declared field out. |
| `PARTIAL` | The route answered but a scored field is empty. |
| `PENDING` | The probe could not complete here (no model key on this host, or a timeout). Not a pass. |
| `FAIL` | The route is unreachable, answered with a non-200, fail-closed on input the spec already declares, or the manifest claims an intent id the catalogue does not have. |
| `UNDECLARED` | The catalogue lists the intent but publishes no request or response field (`request: null`, `response: null`), so no probe can grade it. The gap is in the spec, not the route, and it is counted separately rather than passed or failed. |

Current run, against https://praman-desk-live.vercel.app on `2027-01-01T12:45Z`. PR #71 and PR #72 changed docs and manifests only, so the routes it graded are the ones production serves. The script reports 112 claimed routes, 103 of which have a published spec and 9 of which claim an intent id the catalogue does not define:

| Result | Count |
|---|---|
| `PASS` | 93 |
| `UNDECLARED` | 10 |
| `PENDING` | 0 |
| `FAIL` (all non-canonical intent ids, listed below) | 9 |
| `THIN` / `PARTIAL` | 0 / 0 |

Every one of the 88 answering routes carries all of its declared field names and every scored field. The nine failures are routes in `manifests/isolated-wave5/` whose intent ids (`WAREHOUSE_INVENTORY`, `SKU_IN_STOCK`, `MINING_INTELLIGENCE_GENERAL`, `MULTI_MINER_DISCREPANCY_ARBITRATION`, `AUSTRALIAN_SOCI_CONTEXT`, `CASCADE_IMPACT_MODEL`, `CYBER_INCIDENT_BRIEF`, `FORECAST_CALIBRATION`, `INFRA_DEPENDENCY_GRAPH`) are not in the catalogue, so no caller can grade them; the routes themselves answer.

What this pass changed, all of it re-checked by `node scripts/test-judge-gap-routes.mjs`:

| Route | Was | Now |
|---|---|---|
| `/api/miner/sla-compliance` | Answered a status line and withheld uptime as "tenant telemetry only", and named its measured value `observed_pct` rather than the declared `uptime_pct` | Reads the provider's own Statuspage incident feed, sums the major and critical incidents inside the requested window and reports `uptime_pct` plus `sla_target_pct`. Minor incidents are reported separately, never counted as downtime. A window the feed does not reach back to is measured from the oldest incident it holds and the answer says which sub-window it covers. |
| `/api/miner/delivery-window` | `transit_days_min` and `transit_days_max` were always null | Reports the carrier's published service standard for the service level named (overnight 1, two-day 2, three-day 3, ground 1-5 domestic, 1-12 international) with `is_estimate: true` and `transit_days_basis`. No carrier named, no figure invented. |
| `/api/miner/sports-score` | Searched only TheSportsDB's sampled event index, missing most fixtures | Reads the same ESPN scoreboard as `/api/miner/game-result` first and falls back to TheSportsDB. Resolves `Arsenal vs Chelsea 2025-03-16`, which the sampled index missed. |
| `/api/miner/wash-trading` | Reported `wash_volume_pct: 0` and "does not look wash traded" for an address whose transfer window held no transfers | A verdict of organic now needs a measurement behind it. Thin evidence gives `inconclusive` with the share withheld, and the answer states which evidence was missing. Ambiguous contract addresses now resolve to the deepest readable chain instead of whichever pool the search listed first. |
| `/api/miner/grid-power-price` | - | Unchanged: an unparseable interval already fell back to the latest published day-ahead interval. The judge was sending the literal string `sample` as a zone, which no feed can answer. |

The judge's own probe map is part of this: a placeholder like `sample` measures the refusal path, not the route, so routes whose subject is a token, a CVE, a market zone, a month or a fixture are now probed with a real one, dated from the run so the probe does not age out.

### Pass 3: the shapes a grader writes, not the shapes we tested

Three graded routes answered 2 of 5 prompts because they only handled the form our own tests send. The rule this pass applies is that the route has to read the request the way the contract describes it, and answer in the declared field names whether or not the caller's wording matches ours.

| Route | Was | Now |
|---|---|---|
| `/api/miner/code-patch` | Recognised a repository URL, a commit URL and `owner/repo@sha`, and nothing else. `Check PR #60 in owner/repo`, `MR !12 in group/sub/project`, `Check branch main of owner/repo`, `{"repo":"owner/name","commit":"sha"}` and `CI reported success on all 3 checks` all fell through to "no patch supplied" | Every one of those shapes resolves. The reference-first order is parsed (`pull request #60 in owner/repo`, `MR !12 for group/project`), GitLab projects keep their nested group, a JSON request is read by its own keys with numeric or string values, a branch or tag resolves to its head commit so `commit` is a commit rather than a ref name, and a stated CI result ("CI reported success", "the build failed", "still in progress") is answered as stated evidence when no repository is named |
| `/api/miner/news-search` | Answered `answer` and `headlines` only, so `result_count`, `sources` and `brief` were absent, and the direct Google News path dropped the items and their links entirely. Google News links are JavaScript redirects, so there was no publisher URL anywhere in the answer | Declares all four fields. Bing News RSS supplies the publisher article URL (its click shim names it, so it is unwrapped) with publisher and date; Google News is used for titles and freshness only. The same story from two feeds is kept once, ranking prefers items a reader can open and spreads the list across publishers, and `brief` says how old the newest item is and whether links were withheld. A query that names no subject (`news`) or has no coverage returns `insufficient_evidence` with `result_count: 0` and `sources: []` rather than an empty list dressed as a result |
| `/api/miner/sports-score` | Needed two team names. `latest NBA score` searched for a team called "latest NBA score" and returned "No verified fixture score found" | Reads the league's own ESPN scoreboard for the last eight days when a league is named and no team is: the most recent completed game, or the game in progress, with a note naming the league. A league with nothing in that window says so instead of naming a game, and a fixture query still resolves by both teams |

Also on this pass, three intents that answered in a house vocabulary but were reported `THIN`: `TEXT_GENERATION_GENERAL` now derives `title` from the first sentence of the answer, and `AGENT_TASK_GENERAL` and `TASK_COMPLETION_GENERAL` return `steps` taken from the list the answer already contains. `AGENT_TASK_GENERAL.sources` is answered as null with the reason written down in `src/intelligence/contract-fields.mjs`, because that answer is one model call over the prompt and reads no page.

The prompt shapes are pinned by `node scripts/test-graded-intent-shapes.mjs`, which sends the graded wording rather than ours: a pull request in prose, a nested GitLab merge request, a branch named before the repository, a JSON request, a stated CI pass and fail, a Bing click shim, a duplicate story across two feeds, a league query with no team, and a league with nothing in its window.

## 4. On-chain records (2 minutes)

- Miner #6314 is active on the Sepolia Diamond [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b). Registration evidence: tx [`0xaa48078e...2d7c9b`](https://sepolia.etherscan.io/tx/0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b), block 12294906, pointing at `miner.yaml` in commit `83f1323b` (current values: `evidence/miner-registration-live.json`). Status: <https://devnode.telegraphprotocol.com/api/miners/6314> (94 bonded intents, 58 approved, 25 rejected, 11 inconclusive and 4 open warnings, read against the `miner.yaml` copy at `dc0b237`).
- PramanEscrowV2 (current, three-party) [`0x40959d8a...3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564). Deal A settlement: [`0x1547c044...4cec`](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec). Receipts: `evidence/praman-escrow-v2-receipts.json`. The contract is unaudited.
- PramanEscrow v1 (superseded). The PO-ALI-9021 split (0.80 to the seller, 0.20 refunded): [`0xbfc22464...6e99`](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99). The halt and refund: [`0xc69358c2...28e0`](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0). Note that `/api/trade-assurance/audit` still reports the v1 contract address.
- Takar dispute resolutions signed by our contributor wallet: [`0x28d3ff9c...67ea`](https://sepolia.etherscan.io/tx/0x28d3ff9c941714af3f15ec1776dec0a218ba23f826359bea4636804035ea67de) (block 12200597) and [`0x976d78bb...7f13`](https://sepolia.etherscan.io/tx/0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13) (block 12200598).
- Solana Devnet spend-guarded settlement of 0.001 SOL: [`B4GkJP8Y...33Q`](https://solscan.io/tx/B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q?cluster=devnet).

## 5. Run it locally (optional)

```bash
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk
npm install
npm test                  # full suite, no keys needed
npm run verify:judge      # every claimed intent probed against its published contract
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
- Some docs said 18 MCP tools. The server exposes 39.
- The sanctions corpus was cited as 19,629 (SDN only). The bundled snapshot holds 20,022, including non-SDN and CMIC entries. The runtime also refreshes from treasury.gov at boot, so `/api/health` can report a slightly larger number than the snapshot; the snapshot is the pinned artifact, the endpoint is what is loaded.
- Earlier drafts used `praman-desk.vercel.app` as the primary host. Vercel disabled that deployment; the working host is `praman-desk-live.vercel.app`.
- Earlier drafts of this page said the ledger held 30 paid calls and 2 escrow settlements, and that #6314 was at 60 approved and 34 rejected. The ledger answers 32 paid calls, the escrow records live in separate arrays, and #6314 reads 58 approved, 25 rejected and 11 inconclusive. Both were corrected on 2027-01-01 rather than left as pasted snapshots.
<!-- claims-ignore:end -->

`npm run verify:claims` and `npm run verify:urls` now fail the build if any of these drift again.

## What is real and what is simulated

- Real: sanctions screening against the OFAC lists loaded at startup, GLEIF and ASIC company lookups, GSQ survey catalogue queries, SHA-256 and signature checks, every Sepolia and Devnet transaction linked above, and the 32 paid Telegraph miner calls in the ledger.
- Simulated: the $100,000 PO-ALI-9021 order and its delivery receipt, the five spend-guard threat scenarios, and the $79,373 benchmark (fixed scenario inputs, not recorded losses).
- Testnet only: no mainnet funds are used anywhere.
