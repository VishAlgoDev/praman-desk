# Part 2 submission facts

Single source of truth for the numbers we quote to judges. Every line names where the number comes
from and how to re-check it. When this file disagrees with another document, this file is current and
the other document is out of date.

Latest snapshot: **2027-01-01, after PR #56 merged and deployed, and after wave 5 was uploaded.**

Each fact below is marked with how it can be checked:

* **repo** means a command in this checkout reproduces it.
* **live** means a public URL returns it, and the URL is given.
* **operator-held** means the operator read it from a service this checkout cannot reach, or holds the
  receipt outside the repository. Those figures are quoted as reported, never re-derived.

## Production

| Fact | Value | How |
| --- | --- | --- |
| Production commit | `96c40c60da4791b4157736258a6c812c17f4f9cc` (squash merge of PR #56) | repo |
| Vercel deployment | `dpl_5pndNDi8KHjHumVUMpJLDAtw86wJ` | operator-held |
| Previous production commits | `edf3fbc4ac75f8483f4b7c0b28bc9362dd951bab` (PR #55), `be4eeabe4db244e42e369efa6ae9206dd7623f8f` (PR #54), `d39ff90eb29cc6519501747d66da65a7942d5cd8` (PR #53) | repo |
| Live host | `praman-desk-live.vercel.app` | live |

### Live answers re-read on 2027-01-01

| Route | Request | Answer |
| --- | --- | --- |
| `/api/miner/code-patch` | `?patch=` the commit URL of `96c40c6` | `conclusion: success`, `passed: true`, `commit: 96c40c60da4791b4157736258a6c812c17f4f9cc`, `pipeline: .../actions/runs/53077829551/job/164360272787`, "All 2 check runs for VishAlgoDev/praman-desk at 96c40c60da47 finished with success" |
| `/api/miner/threat-ip` | `?ip=45.33.32.156` | `EXPOSED`, `malicious: false`, four feeds answered |
| `/api/miner/web-search` | `?query=telegraph protocol hackathon` | `Found`, `2027-01-01 23:59 UTC`, four tracks, `$3,000` |
| `/api/ledger` | none | `totalPaidCalls: 32`, `totalSpentUsd: 0.30`, wallet `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` |
| `devnode.telegraphprotocol.com/api/miners/6314` | none | `activation_status: active`, `94` supported intents, `min_price_usdc: 10000`, yaml pinned at `dc0b237`, `4` warnings |

The code-patch line is the one that matters for #7909: the route read a live GitHub Actions check run
for the deployed commit and returned the contract's four fields, which is what the intent asks for.

The earlier `be4eeab` fixes were also verified live: a prose `?question=` on threat-ip answers
`EXPOSED` with `malicious: false`, and the same fix parses an inline diff out of `?question=` on
code-patch.

### The four live warnings on miner #6314

`devnode.telegraphprotocol.com/api/miners/6314` reports four warnings, all of one kind: the request
builder maps a required param the route does not declare.

```
GAME_RESULT_GENERAL: /api/miner/game-result has no field for required param(s) game
PRODUCT_AUTHENTICITY_GENERAL: /api/miner/product-authenticity has no field for required param(s) product
MEDIA_AUTHENTICITY_CHECK_GENERAL: /api/miner/media-authenticity has no field for required param(s) media_url
FARE_RULE_VERIFY_GENERAL: /api/miner/fare-rule has no field for required param(s) fare
```

Two of the four are not only a manifest gap. Probed live on 2027-01-01 with the contract param name:

| Request | Answer |
| --- | --- |
| `/api/miner/game-result?game=Arsenal vs Chelsea 2026-11-30` | "No fixture supplied" |
| `/api/miner/product-authenticity?product=Apple AirPods Pro 2 serial H2XQ9K3LMN` | "No valid GTIN/barcode was supplied" |
| `/api/miner/media-authenticity?media_url=https://example.com/clip.mp4` | the URL was read, download returned 404, answer stayed inconclusive |
| `/api/miner/fare-rule?fare=JFK to LHR business class round trip` | the text was read, no published rule matched |

So `game-result` and `product-authenticity` ignore their contract param name and fail closed. That is
the same class of defect as code-patch before PR #56, and it is not fixed here: clearing the warnings
needs `miner.yaml` param declarations, which PR #57 is not allowed to touch. The route-level aliases
are the next piece of work, and this file records the gap rather than claiming zero warnings.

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

The 256 byte cap is why graders send a reference rather than a diff. PR #56 added
`src/intelligence/ci-evidence.mjs`, which parses GitHub and GitLab references (Actions run, job, pull
request, commit, merge request, pipeline, project, plus the short `owner/repo@sha` form) and reads the
record through the public APIs. An inline diff remains the fallback when no reference is present. A
404, a 401 or a rate limit answers `neutral` with `passed: false` and names the status, so a refused
read is never reported as a pass.

`node scripts/test-code-patch-contract.mjs` re-checks the whole contract offline, and 34 of 34 checks
pass.

## Submission artefacts

| Fact | Value | How |
| --- | --- | --- |
| Isolated miners indexed | 68 | operator-held |
| Isolated miners ACTIVE | 61 of 68, plus `#6314` = 62 live active, 5 pending, 2 rejected | operator-held |
| `#6314` praman-compliance-miner | active, 94 intents, 4 warnings, yaml pinned `dc0b237` | live |
| `#7928` praman-threat-ip | ACTIVE, passed validation on the first attempt after `be4eeab` | operator-held |
| `#6782`, `#6873` | ACTIVE | operator-held |
| `#7909` praman-code-patch | 0 of 4 before `be4eeab`, 1 of 4 after, re-submitted after PR #56 | operator-held |
| `#7909` re-submission | manifest SHA-256 `0xdfd5f87d34e1d70faea2a6908a8e550475dc87da33ea07c973de27f516de2075`, tx `0x46daf321e7e6bddf4679d6b5c2a0c302d5bb31418248b72baa262e2ea78f79ac`, `$0` gas, `$0` extra bond | operator-held |
| prose-v2 adapters on Sepolia | `#3508`, `#3509`, `#3510` | `docs/part2-prose-adapters.md` lists reg id, SHA-256 and Keccak-256 per family |
| Hugging Face Space | 10/10 warm | operator-held, `GET /health` on the evaluator Space |
| Distinct UTC dates with a paid MCP call | 4: 2026-12-22, 2026-12-23, 2026-12-31, 2027-01-01 | `evidence/mcp/2026-12-22T01-55-13-211Z-batch.json` covers the first date; the other three are operator-held |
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

## Wallets

| Wallet | Role |
| --- | --- |
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | primary contributor, miner operator, Sepolia settlements, the address on the live ledger |
| `0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1` | secondary, email-sponsored identity |

Both are one team and are disclosed as such in `docs/part2-submit-draft.md`. Nothing in the pull
requests that added this file signed, registered or moved funds: no wallet, gas, bond or registration
action.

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
the pool has ever rejected.

### Live pool

| Fact | Value | How |
| --- | ---: | --- |
| Rows in the live EvalPool | 13,900 | operator-held, read at the snapshot time |
| Rows admitted | 28 | operator-held |
| Eligible rows | 437 | operator-held |
| Rows rejected | 78 | operator-held |
| Rejections by intent | 78 of 78 are `ACADEMIC_SEARCH_GENERAL`, reason `off_intent` | operator-held |
| Every other intent | 0 rejections | operator-held |
| Wave 3 upload | accepted 2,295, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T00-46-36-423Z.json`, operator-held |
| Wave 4 upload | accepted 3,090, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T01-46-26-630Z.json`, operator-held |
| Wave 5 upload | accepted 3,939, duplicate 0, rejected 0 | receipt `evidence/evalpool-verified-receipts-2027-01-01T02-46-31-165Z.json`, operator-held |
| Wave 6 upload | not uploaded | this checkout |

Wave 6 stays on disk on purpose. Uploading is a separate, explicit step, and no upload ran in the
pull request that added this file.

## How to re-check the parts that live in this checkout

```bash
node scripts/validate-evalpool-rows.mjs
```

Prints `16871/16871 rows are sound (structural only; pass --onchain to check hashes)`.

```bash
node scripts/build-evalpool-wave6.mjs
```

Rebuilds wave 6 from the upstream APIs and fails if any row lacks truth or provenance, or if any
prompt already exists in waves 1 to 5.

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

It does not claim zero manifest warnings on `#6314`. There are four, they are listed above, and two of
them are real route defects rather than documentation gaps.

It does not claim a score, a rank or a rejection-free record for `ACADEMIC_SEARCH_GENERAL`. That
intent has 78 rejections, all `off_intent`, and it is excluded from waves 4, 5 and 6 for that reason.

It does not claim the live pool numbers, the Anjoman miner counts, the upload receipts, the Vercel
deployment id or the paid MCP receipt were read from this checkout. They are operator-held and are
labelled as such everywhere they appear.

It does not claim wave 6 is uploaded. It is built, validated and unsubmitted.
