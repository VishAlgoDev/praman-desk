# Part 2 submission facts

Single source of truth for the numbers we quote to judges. Every line names where the number comes
from and how to re-check it. When this file disagrees with another document, this file is current and
the other document is out of date.

Snapshot time: **2027-01-01 00:47 UTC**.

## Production

| Fact | Value |
| --- | --- |
| Production commit | `be4eeabe4db244e42e369efa6ae9206dd7623f8f` (squash merge of PR #54) |
| Vercel deployment | `dpl_4bEBt4ZzG47dUNmWM32WMFhJSxsg` |
| Live host | `praman-desk-live.vercel.app` |
| Previous production commit | `d39ff90eb29cc6519501747d66da65a7942d5cd8` (PR #53) |

The three fixes in `be4eeab` were checked against the live deployment, not only locally:

| Route | Check | Result |
| --- | --- | --- |
| `/api/miner/threat-ip` | `?ip=45.33.32.156` and a prose `?question=` | `EXPOSED`, `malicious: false`, zero em dashes, four feeds answered (FeodoTracker, GreyNoise, Shodan InternetDB, ipwho.is) |
| `/api/miner/web-search` | `?query=telegraph+protocol+hackathon` | `2027-01-01 23:59 UTC`, four tracks, `$3,000` |
| `/api/miner/code-patch` | inline diff and test log inside `?question=` | diff parsed from the question, test signal read, verdict labelled as static inspection |

## Submission artefacts

| Fact | Value | Re-check |
| --- | --- | --- |
| Isolated miners indexed | 68 | operator index, not in this checkout |
| prose-v2 adapters on Sepolia | `#3508`, `#3509`, `#3510` | `docs/part2-prose-adapters.md` lists reg id, block and transaction for each |
| Hugging Face Space | 10/10 warm | `GET https://<space>/health`, operator run at the snapshot time |
| Distinct UTC dates with a paid MCP call | 4: 2026-12-22, 2026-12-23, 2026-12-31, 2027-01-01 | `evidence/mcp/2026-12-22T01-55-13-211Z-batch.json` covers the first date; the other three are operator records kept outside this checkout |

## Wallets

| Wallet | Role |
| --- | --- |
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | primary contributor, miner operator, Sepolia settlements |
| `0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1` | secondary, email-sponsored identity |

Both are disclosed here and in `docs/HACKATHON_SUBMISSION_BLURB.md`. Nothing in the pull request that
added this file signed, registered or moved funds: no wallet, gas, bond or registration action.

## EvalPool

### On disk in this checkout

| Batch | Rows | Periods and pages read |
| --- | ---: | --- |
| `eval-data/verified` | 2,207 | first batch as submitted |
| `eval-data/verified-wave2` | 1,945 | FX months 7 to 12 back, weather 2025-04-01 to 2025-05-10, NVD days 130 to 250, GLEIF pages 3 to 5, extra WDI countries, OFAC 320 to 640 |
| `eval-data/verified-wave3` | 2,295 | FX months 13 to 20 back, weather 2025-02-15 to 2025-03-31, NVD days 250 to 400, GLEIF pages 6 to 9, second WDI indicator set, OFAC 640 to 1000 |
| `eval-data/verified-wave4` | 3,090 | FX months 21 to 28 back, weather 2024-11-01 to 2025-01-31, NVD days 400 to 640, GLEIF pages 10 to 15, third WDI country set, OFAC 1000 to 1500 |
| **total** | **9,537** | |

Every row in all four batches carries `truth` equal to its `chosen` side and provenance with
`source_kind`, `source_url`, `observed_at` and `response_sha256`. No prompt repeats across the four
batches. `eval-data/verified-wave4` holds no `ACADEMIC_SEARCH_GENERAL` row, because that intent is the
only one the pool has ever rejected.

### Live pool

| Fact | Value | Source |
| --- | ---: | --- |
| Rows in the live EvalPool | 6,871 | Devnode, read by the operator at the snapshot time |
| Rows admitted | 13 | same |
| Rows rejected | 59 | same |
| Rejections by intent | 59 of 59 are `ACADEMIC_SEARCH_GENERAL`, reason `off_intent` | same |
| Every other intent | 0 rejections | same |
| Wave 3 upload | accepted 2,295, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T00-46-36-423Z.json`, held by the operator, not in this checkout |
| Wave 4 upload | not uploaded | this checkout |

Wave 4 stays on disk on purpose. Uploading is a separate, explicit step and no upload ran in the pull
request that added this file.

## How to re-check the parts that live in this checkout

```bash
node scripts/validate-evalpool-rows.mjs
```

That prints `9537/9537 rows are sound (structural only; pass --onchain to check hashes)`.

```bash
node scripts/build-evalpool-wave4.mjs
```

Rebuilds wave 4 from the upstream APIs and fails if any row lacks truth or provenance, or if any
prompt already exists in waves 1 to 3.

```bash
npm test
```

Runs the full suite, including the three intent checks added in `be4eeab` and the row validator.

## What this file does not claim

It does not claim a score, a rank or a rejection-free record for `ACADEMIC_SEARCH_GENERAL`. That
intent has 59 rejections, all `off_intent`, and it is excluded from wave 4 for that reason.

It does not claim the live pool numbers were read from this checkout. They were read from Devnode by
the operator at the snapshot time, and the receipts are held outside the repository.
