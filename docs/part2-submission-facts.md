# Part 2 submission facts

Single source of truth for the numbers we quote to judges. Every line names where the number comes
from and how to re-check it. When this file disagrees with another document, this file is current and
the other document is out of date.

Latest snapshot: **2027-01-01, after PR #55 merged and wave 4 was uploaded**.

## Production

| Fact | Value |
| --- | --- |
| Production commit | `edf3fbc4ac75f8483f4b7c0b28bc9362dd951bab` (squash merge of PR #55) |
| Previous production commits | `be4eeabe4db244e42e369efa6ae9206dd7623f8f` (PR #54), `d39ff90eb29cc6519501747d66da65a7942d5cd8` (PR #53) |
| Last recorded Vercel deployment | `dpl_4bEBt4ZzG47dUNmWM32WMFhJSxsg` for `be4eeab`; the deployment id for `edf3fbc` was not recorded here |
| Live host | `praman-desk-live.vercel.app` |

The three fixes in `be4eeab` were checked against the live deployment, not only locally:

| Route | Check | Result |
| --- | --- | --- |
| `/api/miner/threat-ip` | `?ip=45.33.32.156` and a prose `?question=` | `EXPOSED`, `malicious: false`, zero em dashes, four feeds answered (FeodoTracker, GreyNoise, Shodan InternetDB, ipwho.is) |
| `/api/miner/web-search` | `?query=telegraph+protocol+hackathon` | `2027-01-01 23:59 UTC`, four tracks, `$3,000` |
| `/api/miner/code-patch` | inline diff and test log inside `?question=` | diff parsed from the question, test signal read, verdict labelled as static inspection |

## CODE_PATCH_VERIFY_GENERAL and the real contract

`GET https://devnode.telegraphprotocol.com/engine/v1/intents/CODE_PATCH_VERIFY_GENERAL` names one
request field and four answer fields. This is the contract, quoted from the spec:

| Side | Field | Type |
| --- | --- | --- |
| request | `patch` | string, "Repository and commit, pull request or CI run to check" |
| response | `conclusion` | enum: `success`, `failure`, `cancelled`, `skipped`, `neutral`, `timed_out`, `pending` |
| response | `passed` | bool, scored |
| response | `commit` | string, commit SHA or ref checked |
| response | `pipeline` | string, name or URL of the CI run or pipeline |

The request field is capped at 256 bytes, which is why graders send a reference rather than a diff.
Before PR #56 the route only read inline diffs, so #7909 scored 1 of 4 on this intent. PR #56 makes
the route read the reference: GitHub and GitLab commits, pull requests, merge requests, pipelines,
Actions runs and jobs are resolved through the public APIs, and an inline diff stays as the fallback
when no reference is present. A refused or missing read answers `neutral` with `passed: false` and
says which HTTP status came back; it never reports a pass it did not read.

## Submission artefacts

| Fact | Value | Re-check |
| --- | --- | --- |
| Isolated miners indexed | 68 | operator index, not in this checkout |
| Isolated miners ACTIVE | 61 of 68, plus `#6314` = 62 live active, 5 pending, 2 rejected | Anjoman, read by the operator at the snapshot time |
| `#7928` praman-threat-ip | ACTIVE, passed validation on the first attempt after `be4eeab` | same |
| `#6782`, `#6873` | ACTIVE | same |
| `#7909` praman-code-patch | 0 of 4 before `be4eeab`, 1 of 4 after, addressed by PR #56 | same |
| prose-v2 adapters on Sepolia | `#3508`, `#3509`, `#3510` | `docs/part2-prose-adapters.md` lists reg id, block and transaction for each |
| Hugging Face Space | 10/10 warm | `GET https://<space>/health`, operator run at the snapshot time |
| Distinct UTC dates with a paid MCP call | 4: 2026-12-22, 2026-12-23, 2026-12-31, 2027-01-01 | `evidence/mcp/2026-12-22T01-55-13-211Z-batch.json` covers the first date; the other three are operator records kept outside this checkout |

### The paid call of 2027-01-01

A real paid call was made through the official client, `@telegraphprotocol/telegraph-protocol-mcp@2.4.5`,
not through our own miner:

| Field | Value |
| --- | --- |
| Intent | `FX_NOW_EUR` |
| Miner | independent miner `6597`, slug `bc-s2p2-fx-frankfurter` |
| Rate | `0.94473` |
| Cost | `cost_usd 0.01` |
| Receipt hash | `0x531e8222a56bd6f6e648ba42feea7a82a47a7d4dd0d509a162e4e280c3cdeebe` |
| Signal hash | `0x0100d29a9a766c6de4ba44be3888c544444b51ea51fc3731936a1c1b80ca53fc` |

The receipt is held by the operator and is not in this checkout, so the figures above are cited as
operator-held rather than re-derived here. What matters for the submission is that the call went to
another operator's miner and settled, which is the buyer side of the market working.

## Wallets

| Wallet | Role |
| --- | --- |
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | primary contributor, miner operator, Sepolia settlements |
| `0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1` | secondary, email-sponsored identity |

Both are disclosed here and in `docs/HACKATHON_SUBMISSION_BLURB.md`. Nothing in the pull requests that
added this file signed, registered or moved funds: no wallet, gas, bond or registration action.

## EvalPool

### On disk in this checkout

| Batch | Rows | Periods and pages read |
| --- | ---: | --- |
| `eval-data/verified` | 2,207 | first batch as submitted |
| `eval-data/verified-wave2` | 1,945 | FX months 7 to 12 back, weather 2025-04-01 to 2025-05-10, NVD days 130 to 250, GLEIF pages 3 to 5, extra WDI countries, OFAC 320 to 640 |
| `eval-data/verified-wave3` | 2,295 | FX months 13 to 20 back, weather 2025-02-15 to 2025-03-31, NVD days 250 to 400, GLEIF pages 6 to 9, second WDI indicator set, OFAC 640 to 1000 |
| `eval-data/verified-wave4` | 3,090 | FX months 21 to 28 back, weather 2024-11-01 to 2025-01-31, NVD days 400 to 640, GLEIF pages 10 to 15, third WDI country set, OFAC 1000 to 1500 |
| `eval-data/verified-wave5` | 3,939 | FX months 29 to 36 back, weather 2024-08-01 to 2024-10-31, NVD days 640 to 880, GLEIF pages 16 to 21, first WDI country set against the second indicator set, OFAC 1500 to 2200 |
| **total** | **13,476** | |

Every row in all five batches carries `truth` equal to its `chosen` side and provenance with
`source_kind`, `source_url`, `observed_at` and `response_sha256`. No prompt repeats across the five
batches. Waves 4 and 5 hold no `ACADEMIC_SEARCH_GENERAL` row, because that intent is the only one the
pool has ever rejected.

### Live pool

| Fact | Value | Source |
| --- | ---: | --- |
| Rows in the live EvalPool | 9,961 | Devnode, read by the operator at the snapshot time |
| Eligible rows | 437, up from 422 | same |
| Rows admitted | 5 | same |
| Rows rejected | 78 | same |
| Rejections by intent | 78 of 78 are `ACADEMIC_SEARCH_GENERAL`, reason `off_intent` | same |
| Every other intent | 0 rejections | same |
| Wave 3 upload | accepted 2,295, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T00-46-36-423Z.json`, operator-held |
| Wave 4 upload | accepted 3,090, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T01-46-26-630Z.json`, operator-held |
| Wave 5 upload | not uploaded | this checkout |

Wave 5 stays on disk on purpose. Uploading is a separate, explicit step and no upload ran in the pull
request that added this file.

## How to re-check the parts that live in this checkout

```bash
node scripts/validate-evalpool-rows.mjs
```

That prints `13476/13476 rows are sound (structural only; pass --onchain to check hashes)`.

```bash
node scripts/build-evalpool-wave5.mjs
```

Rebuilds wave 5 from the upstream APIs and fails if any row lacks truth or provenance, or if any
prompt already exists in waves 1 to 4.

```bash
node scripts/test-code-patch-contract.mjs
```

Checks the intent contract: the seven allowed conclusions, the GitHub and GitLab reference parsing,
the folding of check runs and pipeline statuses, honest handling of 404, 401 and rate limits, and the
four answer fields on every path.

```bash
npm test
```

Runs the full suite, including the three intent checks added in `be4eeab`, the contract checks added
in PR #56 and the row validator.

## What this file does not claim

It does not claim a score, a rank or a rejection-free record for `ACADEMIC_SEARCH_GENERAL`. That
intent has 78 rejections, all `off_intent`, and it is excluded from waves 4 and 5 for that reason.

It does not claim the live pool numbers were read from this checkout. They were read from Devnode by
the operator at the snapshot time, and the receipts are held outside the repository.

It does not claim a Vercel deployment id for `edf3fbc`. Only `dpl_4bEBt4ZzG47dUNmWM32WMFhJSxsg` for
`be4eeab` was recorded.
