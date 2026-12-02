# With vs Without Telegraph: Empirical Counterfactual Benchmark

> Run date: 2026-12-02T04:17:40.512Z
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
| A | Bare LLM, no tools | not run | 0 | 0 | - | - |
| B | Raw Telegraph ranked route (paid) | not run | 0 | 0 | - | - |
| C | Praman Desk local server | ran (praman-desk-local) | 24 | 21 | 87.5% | 53 ms |

Accuracy is correct answers divided by all attempted tasks. Errors count as misses.

### Correct per category

| Category | C (Praman Desk) | A (bare LLM) | B (Telegraph raw) |
|---|---|---|---|
| sanctions | 4/4 | - | - |
| invoice_arithmetic | 4/4 | - | - |
| cve_cvss | 4/4 | - | - |
| erc20_supply | 4/4 | - | - |
| contract_obligation | 1/4 | - | - |
| wash_trading | 4/4 | - | - |

## Praman Desk misses

- **CON-02** (contract_obligation): expected BREACH. Praman Desk answered UNCLEAR (raw field value: "Unclear").
- **CON-03** (contract_obligation): expected COMPLIANT. Praman Desk answered UNCLEAR (raw field value: "Unclear").
- **CON-04** (contract_obligation): expected COMPLIANT. Praman Desk answered UNCLEAR (raw field value: "Unclear").

## Arms not run

- **Arm A**: No LLM provider key found. Checked OPENROUTER_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, NVIDIA_API_KEY in the environment, .env and .env.local.
- **Arm B**: TELEGRAPH_LIVE is not set to 1. Live paid calls are off by default, so nothing was spent.

Without arm A or B, this run does not measure a with-vs-without difference. It only measures how often Praman Desk gave the expected answer on these tasks.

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
