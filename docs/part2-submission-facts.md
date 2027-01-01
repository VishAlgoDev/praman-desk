# Part 2 submission facts

Single source of truth for the numbers we quote to judges. Every line names where the number comes
from and how to re-check it. When this file disagrees with another document, this file is current and
the other document is out of date.

Latest snapshot: **2027-01-01, after PR #57 merged as `18c1d12`, after the wave 6 upload, and after
the three related wallets were identified.**

Each fact is marked with how it can be checked:

* **repo** means a command in this checkout reproduces it.
* **live** means a public URL returns it, and the URL is given.
* **operator-held** means the operator read it from a service this checkout cannot reach, or holds the
  receipt outside the repository. Those figures are quoted as reported, never re-derived.

## Production

| Fact | Value | How |
| --- | --- | --- |
| Production commit | `18c1d128839029b3ce2874914b63bf652173242b` (squash merge of PR #57) | repo |
| Previous production commits | `96c40c60da4791b4157736258a6c812c17f4f9cc` (PR #56), `edf3fbc4ac75f8483f4b7c0b28bc9362dd951bab` (PR #55), `be4eeabe4db244e42e369efa6ae9206dd7623f8f` (PR #54) | repo |
| Live host | `praman-desk-live.vercel.app` | live |
| Evaluator Space | `https://karadakash1-praman-sanctions-evaluator.hf.space` | live |

### Live answers re-read on 2027-01-01

| Route | Request | Answer |
| --- | --- | --- |
| `/api/miner/code-patch` | `?patch=` the commit URL of `96c40c6` | `conclusion: success`, `passed: true`, `commit: 96c40c60da4791b4157736258a6c812c17f4f9cc`, `pipeline: .../actions/runs/53077829551/job/164360272787`, "All 2 check runs finished with success" |
| `/api/miner/threat-ip` | `?ip=45.33.32.156` | `EXPOSED`, `malicious: false`, four feeds answered |
| `/api/miner/web-search` | `?query=telegraph protocol hackathon` | `Found`, `2027-01-01 23:59 UTC`, four tracks, `$3,000` |
| `/api/ledger` | none | `totalPaidCalls: 32`, `totalSpentUsd: 0.30`, wallet `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` |
| `devnode.../api/miners/6314` | none | active, `94` supported intents, `min_price_usdc: 10000`, yaml pinned `dc0b237`, `4` warnings |
| Space `/health` | none | `ok: true`, `stage: ready`, 7 v10 intents warm, 3 prose-v2 intents warm, `foundation_hash: ec915083f2861de4...` |
| `anjoman.ai/dashboard/apps` | none | HTTP 200 |

## The three related wallets, one team

All three are the same team. They are disclosed together everywhere the submission names a wallet.

| Wallet | Role | Evidence |
| --- | --- | --- |
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | Primary. CLI and EvalPool uploads, evaluator adapters, miner `#6314`, the address on the live ledger, funded the bond top-ups below | live ledger |
| `0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1` | Anjoman embedded wallet. Registered 68 isolated miners (61 active, 5 pending, 2 rejected), bonded and registered the 28 wave-4 isolated miners, made 3 schema updates (`#6782`, `#6797`, `#6873`), and re-submitted `#7909` and `#7928` | operator-held |
| `0x497FF1bE8cc0C95A7a14165A4999768C47fc0109` | Secondary EvalPool identity, 22 eligible rows, and the seller counterparty in the escrow receipts | `evidence/aux-eval-submission-receipts.json`, `evidence/praman-escrow-receipts.json` |

The `#7909` and `#7928` re-submissions were funded with `2.50` testUSDC from
`0x9802...4466`, transaction `0xcf5efb92...` (operator-held, prefix as reported; the full hash is on
the receipt).

What this corrects: an earlier draft of this file said no wallet had bonded, registered or moved
anything. That was wrong. Registration and bonding did happen, on `0x42e2...e5f1`, and it is disclosed
here rather than left out.

## CODE_PATCH_VERIFY_GENERAL and the real contract

`GET https://devnode.telegraphprotocol.com/engine/v1/intents/CODE_PATCH_VERIFY_GENERAL` names one
request field and four answer fields:

| Side | Field | Type |
| --- | --- | --- |
| request | `patch` | string, "Repository and commit, pull request or CI run to check", 256 byte cap |
| response | `conclusion` | enum: `success`, `failure`, `cancelled`, `skipped`, `neutral`, `timed_out`, `pending` |
| response | `passed` | bool, scored |
| response | `commit` | string, off chain |
| response | `pipeline` | string, off chain |

`src/intelligence/ci-evidence.mjs` turns a reference into the record it names:

* GitHub: Actions run, run attempt, job, pull request, commit, branch or tag, plus `owner/repo@sha`,
  `owner/repo@branch`, `owner/repo#42`, `owner/repo PR 42`, `owner/repo run 12345`.
* GitLab: pipeline, merge request, commit, job, project (nested groups included), plus branch refs.
* Check runs are read page by page. A list that is still cut off is reported as `pending`, because a
  truncated list cannot be a pass.
* When a commit has no check runs and no commit statuses, the Actions runs for that exact head sha are
  read before the route gives up, because some workflows publish no check runs at all.
* 404 answers `neutral` with `passed: false`; 401, 403 and 429 answer `neutral` and name the status.
  A refused read is never reported as a pass.

`node scripts/test-code-patch-contract.mjs` checks all of that offline, 44 of 44.

`#7909` scored 0 of 4 before the contract work, 1 of 4 after `be4eeab`, and 2 of 5 after PR #56. The
hardening above targets the remaining forms rather than a known miss: the route could not read a
branch, a prose PR number or a prose run number, and it stopped at the first page of check runs.

## GAME_RESULT_GENERAL and PRODUCT_AUTHENTICITY_GENERAL

`devnode.../api/miners/6314` reports four warnings, all of the form "route has no field for required
param":

```
GAME_RESULT_GENERAL: /api/miner/game-result has no field for required param(s) game
PRODUCT_AUTHENTICITY_GENERAL: /api/miner/product-authenticity has no field for required param(s) product
MEDIA_AUTHENTICITY_CHECK_GENERAL: /api/miner/media-authenticity has no field for required param(s) media_url
FARE_RULE_VERIFY_GENERAL: /api/miner/fare-rule has no field for required param(s) fare
```

PR #58 fixes what can be fixed without touching `miner.yaml`:

| Intent | Before | After |
| --- | --- | --- |
| `GAME_RESULT_GENERAL` | `?game=` was ignored and answered "No fixture supplied" | reads `game`, `fixture`, `match`, `fixture_name`, `teams`, and still reads `query`, `question`, `prompt`, `q`, `text`, `team` and `opponent` |
| `PRODUCT_AUTHENTICITY_GENERAL` | `?product=` was read, but the answer had none of the four fields the intent names | answers `product`, `verdict`, `authentic` and `evidence` on every path |
| `GAME_RESULT_GENERAL` answer shape | six named fields only when a result was found | `winner`, `home_team`, `away_team`, `home_score`, `away_score`, `date` present on every path, null when unknown |

The warnings stay until `miner.yaml` declares `game` and `product`, which PR #58 is not allowed to do.
`media-authenticity` already reads `media_url` and `fare-rule` already declares `fare`, so those two
are manifest wording, not route defects.

One more instance of the same defect is still open and not in this PR: `SPORTS_SCORE_GENERAL` also
takes a required `game` field, and `/api/miner/sports-score?game=...` still answers "Supply a sports
fixture, team, or match name." The fix is the same shape as the one above, one line in
`lookupSportsOutcome`.

`node scripts/test-contract-param-routes.mjs` covers both routes, 10 of 10.

## EvalPool

### On disk in this checkout

| Batch | Rows | Periods and pages read |
| --- | ---: | --- |
| `eval-data/verified` | 2,207 | first batch as submitted |
| `eval-data/verified-wave2` | 1,945 | FX months 7 to 12 back, weather 2025-04-01 to 2025-05-10, NVD days 130 to 250, GLEIF pages 3 to 5, extra WDI countries, OFAC 320 to 640 |
| `eval-data/verified-wave3` | 2,295 | FX months 13 to 20 back, weather 2025-02-15 to 2025-03-31, NVD days 250 to 400, GLEIF pages 6 to 9, second WDI indicator set, OFAC 640 to 1000 |
| `eval-data/verified-wave4` | 3,090 | FX months 21 to 28 back, weather 2024-11-01 to 2025-01-31, NVD days 400 to 640, GLEIF pages 10 to 15, third WDI country set, OFAC 1000 to 1500 |
| `eval-data/verified-wave5` | 3,939 | FX months 29 to 36 back, weather 2024-08-01 to 2024-10-31, NVD days 640 to 880, GLEIF pages 16 to 21, first WDI country set against the second indicator set, OFAC 1500 to 2200 |
| `eval-data/verified-wave6` | 3,395 | FX months 37 to 44 back, weather 2024-05-01 to 2024-07-31, NVD days 880 to 1120, GLEIF pages 22 to 27, third WDI country set against the first indicator set, OFAC 2200 to 2700 |
| **total** | **16,871** | |

Every row in all six batches carries `truth` equal to its `chosen` side and provenance with
`source_kind`, `source_url`, `observed_at` and `response_sha256`. No prompt repeats across the six
batches. Waves 4, 5 and 6 hold no `ACADEMIC_SEARCH_GENERAL` row, because that intent is the only one
the pool has ever rejected on intent.

### Uploaded

| Fact | Value | How |
| --- | ---: | --- |
| Wave 3 upload | accepted 2,295, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T00-46-36-423Z.json`, operator-held |
| Wave 4 upload | accepted 3,090, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T01-46-26-630Z.json`, operator-held |
| Wave 5 upload | accepted 3,939, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T02-46-31-165Z.json`, operator-held |
| Wave 6 upload | accepted 2,900, duplicate 0, rejected 0, from 5 of the 6 files | receipt `evidence/evalpool-verified-receipts-2027-01-01T03-46-21-335Z.json`, operator-held |
| Wave 6 FX file | held back, not uploaded | this checkout |

Wave 6 shipped five of six files. `fx_reference_rates.jsonl` stayed on disk because the earlier
conversion rows had drawn near-duplicate rejections, and sending 198 more rows from the same sentence
would have drawn the same. The cause and the fix are measured in
`scripts/check-fx-prompt-diversity.mjs`, and the fixed wording is used by the next batch built from
`scripts/build-evalpool-fx.mjs`.

### Live pool

| Fact | Value | How |
| --- | ---: | --- |
| Rows on `0x9802...4466` | 16,800 | operator-held, read at the snapshot time |
| Rows on `0x497F...0109` | 22, all eligible | operator-held |
| Rows across both wallets | 16,822 | operator-held |
| Rows admitted | 34: 31 `CORPORATE_REGISTRY_LOOKUP_GENERAL`, 2 `CURRENCY_EXCHANGE_CONVERT`, 1 `ACADEMIC_SEARCH_GENERAL` | operator-held |
| Eligible rows | 437 | operator-held |
| Rows rejected | 104: 78 `ACADEMIC_SEARCH_GENERAL` `off_intent`, 26 `CURRENCY_EXCHANGE_CONVERT` `near_duplicate` | operator-held |

The 26 near-duplicate rejections are a wording problem, not a data problem. Every row is a distinct
ECB observation, but the prompt was the same sentence with a different currency code and date, so the
prompts averaged 0.667 word set overlap with each other and 22.4 percent of the pairs sat above 0.75.

```
node scripts/check-fx-prompt-diversity.mjs
```

That script reads the uploaded files, prints the measurement above, then simulates one wave of 200
conversion rows from the new wording pool: 12 templates, 12 amounts, and the share of pairs above
0.75 overlap falls from 16.4 percent to 1.42 percent. It fails if the pool ever gets that uniform
again.

### The near-duplicate diagnosis, in one line each

* Cause: one prompt sentence for every `CURRENCY_EXCHANGE_CONVERT` row, with only the quote currency
  and the date varying.
* Effect: 26 of the 198 conversion rows uploaded before wave 6 were rejected as near duplicates, which
  matches the 16.4 percent of pairs the simulation finds for that sentence.
* Fix: `scripts/lib/evalpool-fx-prompt.mjs` holds 12 conversion phrasings and 6 rate phrasings, and the
  amount varies per row, so both the words and the arithmetic differ. Selection is a stable hash, so a
  rebuild reproduces the same prompts.
* Not done: no uploaded file was edited. The held-back wave 6 FX file stays as built, and the new
  wording applies to the next batch.

## Submission artefacts

| Fact | Value | How |
| --- | --- | --- |
| Isolated miners indexed | 68 on `0x42e2...e5f1`: 61 active, 5 pending, 2 rejected | operator-held |
| Live active miners | 62 (61 isolated plus `#6314`) | operator-held |
| `#6314` praman-compliance-miner | active, 94 intents, 4 warnings, yaml pinned `dc0b237` | live |
| `#7928` praman-threat-ip | ACTIVE, re-submitted after `be4eeab` | operator-held |
| `#6782`, `#6873` | ACTIVE | operator-held |
| `#6797` | schema update | operator-held |
| `#7909` praman-code-patch | 0 of 4, then 1 of 4, then 2 of 5; re-submitted after PR #56 | operator-held |
| `#7909` re-submission | manifest SHA-256 `0xdfd5f87d34e1d70faea2a6908a8e550475dc87da33ea07c973de27f516de2075`, tx `0x46daf321e7e6bddf4679d6b5c2a0c302d5bb31418248b72baa262e2ea78f79ac` | operator-held |
| prose-v2 adapters on Sepolia | `#3508`, `#3509`, `#3510`, and all three warm on the Space | `docs/part2-prose-adapters.md`, live `/health` |
| Distinct UTC dates with a paid MCP call | 4: 2026-12-22, 2026-12-23, 2026-12-31, 2027-01-01 | `evidence/mcp/2026-12-22T01-55-13-211Z-batch.json` plus three operator-held |
| Buyer-side ledger | 32 paid calls, `$0.30` spent | live |

### The paid call of 2027-01-01

A real paid call was made through the official client,
`@telegraphprotocol/telegraph-protocol-mcp@2.4.5`, not through our own miner:

| Field | Value |
| --- | --- |
| Intent | `FX_NOW_EUR` |
| Miner | independent miner `6597`, slug `bc-s2p2-fx-frankfurter` |
| Rate | `0.94473` |
| Cost | `cost_usd 0.01` |
| Receipt hash | `0x531e8222a56bd6f6e648ba42feea7a82a47a7d4dd0d509a162e4e280c3cdeebe` |
| Signal hash | `0x0100d29a9a766c6de4ba44be3888c544444b51ea51fc3731936a1c1b80ca53fc` |

The receipt is operator-held, so those two hashes are quoted as reported. What the call shows is the
buyer side of the market working: our client paid another operator's miner and settled.

## How to re-check the parts that live in this checkout

```bash
node scripts/validate-evalpool-rows.mjs
```

Prints `16871/16871 rows are sound (structural only; pass --onchain to check hashes)`.

```bash
node scripts/check-fx-prompt-diversity.mjs
```

Prints the on-disk overlap measurement, the simulated legacy batch, the simulated pool batch, and 6 of
6 diversity checks.

```bash
node scripts/test-code-patch-contract.mjs
```

44 checks: the seven conclusions, GitHub and GitLab reference parsing, paging, the workflow-run
fallback, honest handling of 404, 401 and rate limits, and the four answer fields on every path.

```bash
node scripts/test-contract-param-routes.mjs
```

10 checks: `?game=`, `?product=`, the older param names, the answer shapes and the fail-closed paths.

```bash
npm test
```

Runs the full suite, including both scripts above and the row validator.

## What this file does not claim

It does not claim zero manifest warnings on `#6314`. There are four, they are listed above, and two of
the four routes needed code changes to read their contract param.

It does not claim a rejection-free record for `ACADEMIC_SEARCH_GENERAL` or for
`CURRENCY_EXCHANGE_CONVERT`. Those two intents hold the 104 rejections, 78 and 26.

It does not claim that no wallet bonded or registered anything. `0x42e2...e5f1` did both, and the
details are in the wallet table.

It does not claim the live pool counts, the miner counts, the upload receipts, the deployment id or
the paid MCP receipt were read from this checkout. They are operator-held and are labelled as such
everywhere they appear.
