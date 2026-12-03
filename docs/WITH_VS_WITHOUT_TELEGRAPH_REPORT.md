# With vs Without Telegraph: Empirical Counterfactual Benchmark

> Run date: 2026-12-03T21:10:20.802Z
> Reproduce: `npm run benchmark:empirical` (or `node benchmark/run-empirical-counterfactual.mjs`)
> Raw data: `benchmark/empirical-results.json`. Tasks: `benchmark/tasks.json`.

## What this measures

24 fixed tasks in 6 categories (4 each). Each task has a prompt, a ground-truth answer, and a deterministic check. Each arm answers the same task and is graded with the same check.

The arms are:

- **A. Bare LLM**: a model with no tools, given only the prompt.
- **B. Raw Telegraph ranked route**: a paid live call to Telegraph Devnode. Off unless `TELEGRAPH_LIVE=1`.
- **C. Praman Desk**: the local server (`web/server.mjs`) answering over HTTP.

## Results

| Arm | What it is | Status | Tasks attempted | Correct | Accuracy | Median latency |
|---|---|---|---|---|---|---|
| A | Bare LLM, no tools | ran (gemini / gemini-3-flash-preview) | 24 | 19 | 79.2% | 3269 ms |
| B | Raw Telegraph ranked route (paid) | ran (telegraph-devnode) | 24 | 20 | 83.3% | 7296.5 ms |
| C | Praman Desk local server | ran (praman-desk-local) | 24 | 24 | 100% | 82.5 ms |

Accuracy is correct answers divided by all attempted tasks. Errors count as misses.

### Correct per category

| Category | C (Praman Desk) | A (bare LLM) | B (Telegraph raw) |
|---|---|---|---|
| sanctions | 4/4 | 4/4 | 2/4 |
| invoice_arithmetic | 4/4 | 4/4 | 4/4 |
| cve_cvss | 4/4 | 3/4 | 4/4 |
| erc20_supply | 4/4 | 1/4 | 4/4 |
| contract_obligation | 4/4 | 4/4 | 4/4 |
| wash_trading | 4/4 | 3/4 | 2/4 |

## Arm details

**Arm A (bare LLM).** Model: `gemini-3-flash-preview` (gemini). 23 of 24 tasks answered. **This is not a fresh run.** The requested models could not be called today (see below), so the arm A answers come from the earlier real run at 2026-12-03T04:20:24.666Z, graded with the same checks. Tasks that errored in that run were asked again today with the same model (1 re-asked, thinking level `medium`).

Model calls that failed in this run (each recorded, none silently replaced):
- gemini/gemini-4-hydrogen: HTTP 429 daily free-tier quota exhausted (PerDayPerProjectPerModel-FreeTier)
- gemini/gemini-3.8-flash: HTTP 429 daily free-tier quota exhausted (PerDayPerProjectPerModel-FreeTier)

**Arm B (raw Telegraph route).** Each task was one paid call to Telegraph Devnode `/engine/v1/ask` with the task's intent, signed against the testnet escrow (about 0.01 test-USDC each). Answers are read from the miner's own structured fields (`result`: `matched`, `reconciled`, `cvss_score`, `total_supply`, `verdict`), then graded by the same check as the other arms. 24 of 24 calls returned an answer; 0 returned an error. Test-USDC authorised on answered calls in this run: 0.24 (about 0.07 more was authorised on 7 smoke-test calls while debugging; the buyer wallet's on-chain test-USDC balance did not change). Miners that served answers: TxLens, ChainSight - Universal Intelligence & Data Oracle.

**Arm C (Praman Desk).** Local server answering over HTTP on the same machine, so its latency has no payment or network round trip to Telegraph.

## Reading the numbers

Arm B's earlier result of 0 correct was a bug in this script, not 24 wrong answers from Telegraph. The old extractor looked for the answer at the top level of the Devnode response (for example `verdict`), but Devnode returns the miner's fields inside `result`. Every answer was read as empty and graded wrong. It also sent `question` to three intents that expect `token`, `contract` or `subject`, which Devnode rejects. Both are fixed in this run, and the raw answers are stored per task in `benchmark/empirical-results.json`.

Arm B missed on: sanctions: SAN-01, SAN-04; wash_trading: WASH-01, WASH-02. The per-task reasons are listed below. Telegraph answers come from independent miners whose coverage varies between calls, and a miner can return an answer that differs from the ground truth (for example a list lookup that finds no match). The reason for each miss in this run is recorded in the arm B misses list. The `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` intent returns the current supply, while the ground truth here is the supply at block 26,000,000, so it can only match for tokens whose supply has not changed.

What routing through Telegraph adds: live data a model cannot know (current sanctions lists, CVSS scores, on-chain supply), a signed receipt (`signal_hash`) for every answer, and a price of about 0.01 test-USDC per call. Where it lost: it was slower (seconds per paid call against milliseconds locally), it returned gateway and no-miner errors on some earlier test calls, and its answer is only as good as the miner that served it. The arm B score measures one ranked miner per call with no second opinion, so it should be read as the raw route's reliability, not as the value of Telegraph's network.

Caveats: 24 tasks is a small sample. The tasks were written by the Praman Desk team and arm C was developed against them, so arm C's score may be optimistic. Telegraph miner availability changed between calls during testing (gateway 502, 503 and 409 responses were observed), so a re-run can give different arm B numbers. Arm A latency includes model thinking time.

## Arm C (Praman Desk) misses

- None. Praman Desk passed all 24 tasks in this run.

## Arm B (raw Telegraph) misses

- **SAN-01** (sanctions): expected SANCTIONED. Telegraph raw route answered CLEAR [served by TxLens].
- **SAN-04** (sanctions): expected CLEAR. Telegraph raw route answered SANCTIONED [served by TxLens].
- **WASH-01** (wash_trading): expected NOT_WASH. Telegraph raw route answered INCONCLUSIVE [served by TxLens].
- **WASH-02** (wash_trading): expected NOT_WASH. Telegraph raw route answered INCONCLUSIVE [served by TxLens].

## Arm A (bare LLM) misses

- **CVE-02** (cve_cvss): expected 8.8. The model answered 8.1.
- **ERC-02** (erc20_supply): expected 50276063773.19318. The model answered 0.
- **ERC-03** (erc20_supply): expected 2120782.4975338834. The model answered 0.
- **ERC-04** (erc20_supply): expected 4569603984.121124. The model answered 0.
- **WASH-04** (wash_trading): expected WASH. The model returned an error: HTTP 429.

## Arms not run

- None.



## Notes on truth and checks

- ERC-20 supply truth is read from Ethereum mainnet with `totalSupply()` at block 26,000,000 via `https://eth.drpc.org` during each run.
- CVE truth values are NVD CVSS v3.1 base scores. CVE-2017-0144 was checked against the NVD REST API (8.8). The other three were not re-checked in this run.
- Sanctions truth is the OFAC SDN, EU and UN list status recorded in `tasks.json`. The lists are not re-downloaded during the run.
- Wash-trading tasks pass the plain-English scenario to the endpoint as its question. The two organic-buy tasks name ETH and USDC, which the endpoint resolved to live Uniswap pools. The two loop tasks name no real token. Praman Desk labelled them from a pattern match on the description text (signal `SELF_DEALING_PATTERN_DESCRIBED`), not from on-chain transfers. Treat those two passes as a text-pattern result.
- The earlier dollar "loss averted" total is removed. It came from fixed scenario inputs in `benchmark/with-vs-without-telegraph.mjs`, not from a measured run.

## Reproduce

```bash
npm install
npm run benchmark:empirical
```

Set `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` or `NVIDIA_API_KEY` to enable arm A. Set `TELEGRAPH_LIVE=1` to enable arm B; this spends test USDC on each call.
