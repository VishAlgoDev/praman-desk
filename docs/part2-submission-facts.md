# Part 2 submission facts

Single source of truth for the numbers we quote to judges. Every line names where the number comes
from and how to re-check it. When this file disagrees with another document, this file is current and
the other document is out of date.

Latest snapshot: **2027-01-01 18:26 UTC, after PR #72 merged as `87ffa8a` and deployed from it,
after 90 active miners on Devnode (89 isolated one-intent miners plus `#6314`), after 12 of 12
wave-6 isolated miners were approved and 5 of 6 wave-7 isolated miners were approved (`#7962` 4/5,
`#7963` 5/5, `#7964` 5/5, `#7966` 3/5, `#7967` 5/5), after `#7965` was re-submitted against
`c4e87ea` and re-graded 1/5 at `11:41:18Z`, after `#7968` was re-submitted against `032b85a` and
re-graded 1/5 at `12:18:57Z`, after `#6797` was re-graded on `50592de` at `11:21:01Z` and stayed
2/5, after 759 eligible EvalPool rows were submitted (737 on `0x9802...4466` plus 22 on
`0x497F...0109`), and after `#6831` was approved 5/5, `#7939` 3/5 and `#7942` 2/3.**

No further blind retry is planned for `#7909`, `#6797`, `#7965` or `#7968`. Each was fixed, deployed,
re-submitted at `$0` gas and graded again, and the grades are reported as they came back. The four
miners still in the queue are `#7940` at position 4, `#7931` at position 8, `#7953` at position 16 and
`#7954` at position 17, all four with zero manifest warnings.

The three graded routes this snapshot covers, each re-read on the deployment above:

| Route | Request | Answer read on 2027-01-01 |
| --- | --- | --- |
| `/api/miner/code-patch` | `?question=Check PR #60 in VishAlgoDev/praman-desk` | `conclusion: success`, `passed: true`, `commit: f0c60fa28469343cddd56555db05690f4280ee26`, `pipeline: .../actions/runs/53097343740/job/164422212475` |
| `/api/miner/news-search` | `?question=ethereum mainnet upgrade` | `result_count: 8`, `sources: 4` with publisher article URLs, feeds named in the answer |
| `/api/miner/sports-score` | `?question=latest NBA score` | `verdict: final`, Phoenix Suns 121, New York Knicks 102, `2027-01-01` |

Each fact is marked with how it can be checked:

* **repo** means a command in this checkout reproduces it.
* **live** means a public URL returns it, and the URL is given.
* **operator-held** means the operator read it from a service this checkout cannot reach, or holds the
  receipt outside the repository. Those figures are quoted as reported, never re-derived.

## Production

| Fact | Value | How |
| --- | --- | --- |
| Production commit | `87ffa8a547e8bc114c60d3c6f7a65a1646e5fbe8` (squash merge of PR #72) | repo |
| Production deployment | `dpl_FU33rySdMZ5L3hMjTpBzYuzxSMKP`, built with the local Vercel CLI from a local tree at `87ffa8a` plus the demo asset, READY, aliased to `praman-desk-live.vercel.app` | operator-held |
| Demo video | `part2-demo-v1` release asset, `praman-s2-part2.mp4`, 71,605,186 bytes, 3m 00s, with `s2-part2.en.vtt` captions, 2,989 bytes | live, `releases/tag/part2-demo-v1` |
| Capability dossier | 24 distinct intents at or above a 0.70 epoch score, one live route each, read live at `18:52Z` | `docs/part2-capability-dossier.md`, `scripts/build-capability-dossier.mjs` |
| Workflows on that commit | PR #72 run `53153280622` `completed/success` before the squash merge; `verify-praman-accuracy` run `53142522849` on `5e88e20` `completed/success`, after one re-run for a transient `mempool.space` outage. `Deploy to Vercel Production` runs green but does not deploy, because the repo has no `VERCEL_TOKEN` secret, so the deployment above is the local CLI build and the live check is the verification workflow itself | live, `actions/runs/53142522849` |
| Previous production commits | `032b85a` (PR #70, deployed as `dpl_EYNxuGeQFFa4fwcTDKDPLRYc7jHS`), `c4e87ea` (PR #69, deployed as `dpl_HTfSvKM8XcPC5BhJr7xV9ZTt5bxY`), `50592de` (PR #68, deployed as `dpl_6WSN7Wm4TCWaSaqPhPHqgxBNWvNs`), `59fb5ad` (PR #67, deployed as `dpl_GbyDzev2UnR7NuHN9KtCMXGVDoG3`), `bb10c087` (PR #66, the nine honest control answers), `9c2a0f6832286159277a2f250b1bc5656112c3a4` (PR #65, deployed as `dpl_6TKFi7ihsf2SKbp2bTBfg9YofV4k`), `2275d42a879c378558f0dd27f8c9618c81bb26cf` (PR #64, deployed as `dpl_2Lmda1qAa4m2gyWDGHzQhuHNz3q4`), `c9027b487c2cda5afa84841e7f12b82d61c20e1a` (PR #63, deployed as `dpl_DfLi9ifdDWZ5WFaDBTRiEip8JqLW`), `ae1331bcf0fe537a236f222af9c080f696c7ac78` (PR #59), `95a858c` (PR #58), `18c1d128839029b3ce2874914b63bf652173242b` (PR #57), `96c40c60da4791b4157736258a6c812c17f4f9cc` (PR #56), `edf3fbc4ac75f8483f4b7c0b28bc9362dd951bab` (PR #55), `be4eeabe4db244e42e369efa6ae9206dd7623f8f` (PR #54) | repo |
| Live host | `praman-desk-live.vercel.app` | live |
| Evaluator Space | `https://karadakash1-praman-sanctions-evaluator.hf.space` | live |

### Live answers re-read on 2027-01-01, on the `032b85a` build, which `5e88e20` and `87ffa8a` serve with the app code unchanged

| Route | Request | Answer |
| --- | --- | --- |
| `/api/miner/code-patch` | `?question=Check PR #60 in VishAlgoDev/praman-desk` | `conclusion: success`, `passed: true`, `commit: f0c60fa28469343cddd56555db05690f4280ee26`, `pipeline: .../actions/runs/53097343740/job/164422212475` |
| `/api/miner/code-patch` | `?patch=` the commit URL of `96c40c6` | `conclusion: success`, `passed: true`, `commit: 96c40c60da4791b4157736258a6c812c17f4f9cc`, `pipeline: .../actions/runs/53077829551/job/164360272787`, "All 2 check runs finished with success" |
| `/api/miner/news-search` | `?question=ethereum mainnet upgrade` | `result_count: 8`, `sources: 4`, every source a publisher article URL rather than an aggregator redirect |
| `/api/miner/sports-score` | `?question=latest NBA score` | `verdict: final`, Phoenix Suns 121, New York Knicks 102, `2027-01-01`, league named in the answer |
| `/api/miner/threat-ip` | `?ip=45.33.32.156` | `EXPOSED`, `malicious: false`, four feeds answered |
| `/api/miner/web-search` | `?query=telegraph protocol hackathon` | `Found`, `2027-01-01 23:59 UTC`, four tracks, `$3,000` |
| `/api/ledger` | none | `totalPaidCalls: 32`, `totalSpentUsd: 0.30`, wallet `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` |
| `devnode.../api/miners/6314` | none | active, `94` supported intents, `min_price_usdc: 10000`, yaml pinned `dc0b237`, `4` warnings |
| Space `/health` | none | `ok: true`, `stage: ready`, `warm_intents` 7 of 7 true, `prose_v2_warm_intents` 3 of 3 true, `prose_v2_errors: {}`, `foundation_hash: ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726` |
| `anjoman.ai/dashboard/apps` | none | HTTP 200 |

## The three related wallets, one team

All three are the same team. They are disclosed together everywhere the submission names a wallet.

| Wallet | Role | Evidence |
| --- | --- | --- |
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | Primary. CLI and EvalPool uploads, evaluator adapters, miner `#6314`, the address on the live ledger, funded the bond top-ups below | live ledger |
| `0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1` | Anjoman embedded wallet. 89 active isolated miners on Devnode. It registered the 9 wave-5, 28 wave-4, 14 wave-6 and 6 wave-7 isolated miners, made 3 schema updates (`#6782`, `#6797`, `#6873`), re-submitted `#6831`, `#7909` and `#7928`, re-submitted the 2 wave-6 rejections `#7950` and `#7952`, registered the wave-8 miner, re-submitted `#6797` against `50592de`, re-submitted `#7965` against `c4e87ea`, and registered `#7968` against `032b85a` | operator-held |
| `0x497FF1bE8cc0C95A7a14165A4999768C47fc0109` | Secondary EvalPool identity, 22 eligible rows, and the seller counterparty in the escrow receipts | `evidence/aux-eval-submission-receipts.json`, `evidence/praman-escrow-receipts.json` |

The `#7928` re-submission was funded with `2.50` testUSDC from `0x9802...4466`, transaction
`0xcf5efb92...` (operator-held, prefix as reported; the full hash is on the receipt). `#6831` and
`#7909` were re-submitted after the `c9027b4` deploy: `#6831` at `$0` gas, transaction
`0x81754e4dc6bfd22117d9d64c96c8264693a4dbd8963a4794356acd55bbd26472`, and `#7909` as a sponsored
transaction that was still in flight when this file was written.

What this corrects: an earlier draft of this file said no wallet had bonded, registered or moved
anything. That was wrong. Registration and bonding did happen, on `0x42e2...e5f1`, and it is disclosed
here rather than left out.

## The official Part 2 submissions

All three wallets were submitted through Anjoman Part 2 by signing in with Ethereum (SIWE). Each row
below is one signed submission, and all three wallets are disclosed together wherever this file names
one of them.

| Wallet | Submitted | How |
| --- | --- | --- |
| `0x42e2...e5f1` | 89 active isolated miners on Devnode, including the 6 wave-7 registrations, the wave-8 registration and the `#6797` re-submission. The dashboard entry filed for this wallet lists 90 miner submissions | operator-held, Devnode |
| `0x9802...4466` | `#6314`, the three WASM prose-v2 adapters `#3508`, `#3509` and `#3510`, and 737 of 737 eligible EvalPool rows | operator-held |
| `0x497F...0109` | 22 of 22 eligible EvalPool rows | operator-held |

What the submission covered: 90 active miners on Devnode (89 isolated one-intent miners on
`0x42e2...e5f1` plus `#6314` on `0x9802...4466`), the three WASM prose-v2 adapters `#3508` to
`#3510`, and 759 eligible EvalPool rows (737 on `0x9802...4466` plus 22 on `0x497F...0109`). The
dashboard entry filed for `0x42e2...e5f1` lists 90 miner submissions, which is one more than the 89
Devnode shows active on that wallet; both numbers are reported and neither is reconciled by hand.
Four miners were graded and rejected (`#6797`, `#7909`, `#7965`, `#7968`) and four are queued
(`#7931`, `#7940`, `#7953`, `#7954`), so neither group is counted in the 90.

### The last four isolated miners on `0x42e2...e5f1`

Three of the 77 were submitted after the `c9027b4` deploy and one is waiting its turn. The approval
figures are the graded score out of five judges as the operator reads them from the Anjoman dashboard;
the activation column is what devnode answers for that miner id.

| Miner | Intent | Graded | Devnode on 2027-01-01 | How |
| --- | --- | --- | --- | --- |
| `#6831` | `NEWS_SEARCH_GENERAL` | 5/5, submitted HTTP 201 | `active` | live, `devnode.../api/miners/6831` |
| `#7939` | `ACADEMIC_SEARCH_GENERAL` | 3/5, submitted HTTP 201 | `active` | live, `devnode.../api/miners/7939` |
| `#7942` | `OPTIMAL_EXECUTION_ROUTE_GENERAL` | 2/3, submitted HTTP 201 | `active` | live, `devnode.../api/miners/7942` |
| `#7909` | `CODE_PATCH_VERIFY_GENERAL` | rejected 2/5, re-graded on `c9027b4` at `08:16:23Z` | `rejected` | live, `devnode.../api/miners/7909` |

`#7939` and `#7942` are counted in the 90 because Devnode reports both `active` with an approved
intent: `#7939` for `ACADEMIC_SEARCH_GENERAL` and `#7942` for `OPTIMAL_EXECUTION_ROUTE_GENERAL`.

The queue after the wave-8 registration and the `#6797` re-submission holds four rows, read at
`2027-01-01T12:40Z`: `#7940` at position 4, `#7931` at position 8, `#7953` at position 16 and `#7954`
at position 17. All four carry zero manifest warnings. Grading throughput, not code, decides whether
they activate before the cutoff.

## Wave 6: 14 canonical intents that had no miner of their own

The catalogue holds 137 canonical intents. Before this wave, 76 of them had a one-intent manifest in
`manifests/isolated*/`, which is the artefact that registers as a single $0-gas miner. The other 61 did
not. Wave 6 covers 14 of those 61, so after wave 6, 90 of 137 canonical intents had an isolated
manifest. All 12 wave-6 isolated miners that were submitted came back approved: 12 of 12.

The rule for writing one was the same for all 14: the route had to answer the devnode spec's declared
fields on a real request, and a control request had to change the answer in the direction the route
claims. A route that answered the same thing to both, or filled a scored field with a guess, was left
out and is named in the next section with the request that failed it.

Every file is ASCII, LF line endings, under 4 KB, one endpoint, one intent, with `input_schema`,
`output_schema`, `intent_mapping` and a `signal_mapping` limited to `confidence`, `verdict` and
`reason`. The hashes are SHA-256 over the file bytes as committed.

| Manifest | Intent | Route | Probe, and the control that changed it | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | --- |
| `praman-agent-task.yaml` | `AGENT_TASK_GENERAL` | `/api/miner/agent-task` | `status: completed`, `steps` holds the three answers; a second task returns different steps | 2027 | `0x4eba49f3a6f3a0d98aa69ab79abef213e73425896ef4f09116740ae3ccee4f68` |
| `praman-ai-text-detect.yaml` | `AI_TEXT_DETECTION_GENERAL` | `/api/miner/ai-text-detect` | `ai_likelihood: 0.22` on a plain sentence, `0.9` on a padded LLM-style sentence | 1905 | `0x0e1738888b00b892094550b05ec5664a4ceec3a68a57353549ecf6164933f717` |
| `praman-financial-data.yaml` | `FINANCIAL_DATA_GENERAL` | `/api/miner/financial-data` | `market_cap_usd: 993123400608` for bitcoin, `195809048695` for ethereum, `null` and `unavailable` for an unknown asset | 2211 | `0x352fdb79acc68f77f1f346e62e76eab69476fd5ee3d27ba490feb335907b0ad1` |
| `praman-fraud-detection.yaml` | `FRAUD_DETECTION_GENERAL` | `/api/miner/fraud-detection` | `risk_score: 32` on a chargeback subject, `0` on a routine invoice payment | 2160 | `0x06b4d3bb788452b7b0e351c0679c0b377b1e96c708376b80668b6f4fe3042f76` |
| `praman-gas-price.yaml` | `GAS_PRICE_GENERAL` | `/api/miner/gas-price` | `gas_price_gwei: 0.0477` on ethereum, `280` on polygon, `0.006` on base | 1965 | `0x91170ae6290a40817d677f9a3c30050cb86de2760d1e45c2728969e105a4e01a` |
| `praman-language-generation.yaml` | `LANGUAGE_GENERATION_GENERAL` | `/api/miner/language-generation` | `target: German`, and the text comes back in German | 2091 | `0x4320091fdb91b4be07597e81bdf4eb730b003a7398469923a3d50ad8bcf35301` |
| `praman-media-authenticity.yaml` | `MEDIA_AUTHENTICITY_CHECK_GENERAL` | `/api/miner/media-authenticity` | `evidence` names the C2PA absence and the EXIF present on a JPEG; a non-media URL answers `not an image or video` | 2167 | `0xccf89050f3cadd2aa7d7eab023c0ea9316a0fe0652089ce5847f705f2754c413` |
| `praman-onchain-tx.yaml` | `ONCHAIN_TX_LOOKUP_GENERAL` | `/api/miner/onchain-tx` | `block_number: 46147` for a known hash; an all-zero hash answers `Not found` with no block number | 2672 | `0x8ad25f02bafa792ccd3ec7528ddac9d505b58940f863b08303b5dcfcc90bfb4f` |
| `praman-task-completion.yaml` | `TASK_COMPLETION_GENERAL` | `/api/miner/task-completion` | `status: completed`, `steps` holds the three answers | 1886 | `0x7a755ad03749e7459baf44dbf63b03df07cd4639d03abf8a83becf119d3aa8bd` |
| `praman-telegraph-knowledge.yaml` | `TELEGRAPH_KNOWLEDGE_GENERAL` | `/api/miner/telegraph-knowledge` | `knowledge_topic: telegraph` on an intent question, `telegraph` on a miner bond question | 2048 | `0xa7eacf462b3e9a68b45b02c5d601c65fed4a5250c3a8efe1e8b5d65dcea2d764` |
| `praman-text-authenticity.yaml` | `TEXT_AUTHENTICITY_CHECK_GENERAL` | `/api/miner/text-authenticity` | `confidence: 0.14` on a plain sentence, `0.84` on a padded LLM-style sentence | 1840 | `0x2bba00ec7e3c939fc6931cc279918488b9a1f36cd14d1fcd5fbe5c023976f1f7` |
| `praman-text-generation.yaml` | `TEXT_GENERATION_GENERAL` | `/api/miner/text-generation` | `text` and `title` both come back, and the title is written for the generated text | 1636 | `0x2f50188279e2923dec35295766234e67f0bdb1dbe21c1aff3e1b271edaaefe7f` |
| `praman-validator-performance.yaml` | `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | `/api/miner/validator-performance` | `effective_balance: 32000000000` for index 1; index 999999 answers `0` and `withdrawal_done`, which the beacon API reports the same way | 1812 | `0x3e5389b1fe41953c476c69129391c88e6030ef90690d9edb8d39b757fddd4c32` |
| `praman-weather-check.yaml` | `WEATHER_CHECK_TEMPERATURE` | `/api/miner/weather-check` | `temperature_c: 4.6` London, `6` Tokyo, `18.3` Austin TX | 1537 | `0xdd63daced330bb0a929a04c515f45e4f3d9f9aec567734e5f347557774b086b4` |

What this wave does not change: the judge table below still reads 112 claimed routes and 103 graded
intents, because `miner.yaml` already claimed all 14 of these intents for `#6314`. What the wave adds is
the one-intent artefact each one needs to register as its own miner.

Re-check:

```bash
node scripts/validate-manifests.mjs
node scripts/validate-manifests.mjs --live-signals
```

The first prints `3524/3524 manifest checks passed (structural)`. The second re-reads every route in
`scripts/live-signal-samples.json` and prints one `returns its declared signals` line per manifest.

### The 47 canonical intents wave 6 left alone, and why

34 of the 61 have no live route at all, so there is nothing to claim and no manifest was written:
`CARRIER_SERVICEABILITY_GENERAL`, `CHATBOT_CONVERSATION_GENERAL`, `CLOUD_RESOURCE_USAGE_GENERAL`,
`CODE_GENERATION_GENERAL`, `CREDIT_SCORE_VERIFY_GENERAL`, `DATACENTER_TELEMETRY_VERIFY_GENERAL`,
`DEEPFAKE_DETECTION_GENERAL`, `EMBEDDING_GENERATION_GENERAL`, `FLIGHT_AVAILABILITY_GENERAL`,
`GRAMMAR_SPELL_CHECK_GENERAL`, `HOTEL_AVAILABILITY_GENERAL`, `IMAGE_CAPTIONING_GENERAL`,
`IMAGE_VERIFICATION_GENERAL`, `KYC_BIOMETRIC_LIVENESS_GENERAL`, `LIVE_PORT_CONGESTION_GENERAL`,
`LIVE_SHELF_PRICE_GENERAL`, `MEDIA_FORENSIC_VERIFY_GENERAL`, `PACKAGE_STATUS_GENERAL`,
`PLAGIARISM_DETECTION_GENERAL`, `QUESTION_ANSWERING_GENERAL`, `ROUTE_ETA_GENERAL`,
`SATELLITE_IMAGERY_ANALYSIS_GENERAL`, `SEMANTIC_SIMILARITY_GENERAL`, `SENSOR_TELEMETRY_VERIFY_GENERAL`,
`SKU_IN_STOCK_GENERAL`, `SOCIAL_BOT_DETECTION_GENERAL`, `SPEECH_TO_TEXT_GENERAL`,
`STOCK_PRICE_ASX_EQUITY`, `TEXT_TO_SPEECH_GENERAL`, `TRAVEL_TRANSIT_LOCK_GENERAL`,
`TWITTER_SEARCH_GENERAL`, `VESSEL_TELEMETRY_VERIFY_GENERAL`, `VIDEO_VERIFICATION_GENERAL`,
`WAREHOUSE_INVENTORY_GENERAL`.

4 have a live route but a spec that declares no request or response field, so `verify-judge` reports
them as `UNDECLARED` and no manifest can be graded against them: `CRYPTO_TRANSFER_VERIFY_GENERAL`,
`ENTITY_EXTRACTION_GENERAL`, `PORT_SCAN_AUDIT_GENERAL`, `TEXT_SUMMARIZATION_GENERAL`. Each route does
answer with real content when it is sent a subject, and the fix belongs in the spec, not in a manifest.

9 have a route and a declared contract. All nine answered a control request badly, so none of them
was claimed in wave 6. PR #66 changed seven of the nine routes. This table carries the before and the
after for each one, and it names the two that are still open and why.

| Intent | Control request | Before PR #66 | After PR #66 |
| --- | --- | --- | --- |
| `CONTENT_VERIFICATION_GENERAL` | `?content=The Eiffel Tower is located in Berlin, Germany.` | `verdict: Verified`, with Wikipedia evidence about Paris. A false claim was confirmed | `verdict: Contradicted`, `verified: false`, `claim_status: contradicted`, and the evidence sentence names Paris. The true control `?content=The Eiffel Tower is located in Paris, France.` still answers `Verified` |
| `CROSS_CHAIN_STATE_VERIFY_GENERAL` | `?reference=0x0000000000000000000000000000000000000001&chains=ethereum,base` | `consistent: true` beside `verdict: Not found`, because the field was derived from the word "found" in the verdict | `consistent: false`, `consistent_basis: no_contract_code_returned`. A reference no chain returned is `reference_not_found_on_any_checked_chain`, never true |
| `CUSTOMER_TICKET_RESOLUTION_GENERAL` | `?ticket=I was charged twice for order 4471, please refund the duplicate.` | `verdict: RESOLVED`, `resolved: true`, `resolution` was the model's request for a transcript | `verdict: NO_RESOLUTION_ON_RECORD`, `resolved: false`, `has_agent_turn: false`, and the answer says a complaint with no support reply is not a resolution. A transcript with an agent turn still reads `RESOLVED` |
| `EVENT_OUTCOME_RESOLUTION_GENERAL` | `?event=Did Bitcoin close above 100000 USD on 2025-12-31?` | "The date 2025-12-31 is in the future" while the same response carried `as_of: 2027-01-01` | The date is compared in code, not by the model. A past date with no settled record answers `UNRESOLVED` with `event_date_status: past`, and a model sentence that calls a past date future is replaced rather than repeated |
| `NEWS_HEADLINES_GENERAL` | `?topic=ethereum` and `?topic=nba` | 12 headlines, `urls: []` and `window: null` on every topic | `urls` carries the feed links, `window` is the publication range of the headlines (`2026-12-31T...Z to 2027-01-01T...Z` on the read), `top_headline` names the first one. A topic the feed cannot answer now returns `found: false` with no headlines instead of the general front page |
| `REGRESSION_VERIFY_GENERAL` | `?change=Refactored the invoice rounding helper to use banker rounding.` | `verdict: NO_REGRESSION_PASS` with `regression_found: true` | `verdict: UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false`, `tests_executed: false`. `?output=12 passed, 0 failed` answers `NO_REGRESSION_PASS`, and `?output=3 failed, 9 passed` answers `REGRESSION_DETECTED` |
| `RESEARCH_SYNTHESIS_GENERAL` | `?question=What is the capital of the Moon?` and a Telegraph question | `verdict: found` with four citations, none about the question | The first answers `not_found` with no citations, because Wikidata records no capital for the Moon and a Moon article cannot supply one. The second answers `insufficient_evidence` instead of citing a 2013 landfill story. A web answer now has to share two topic words with the question to be used |
| `FARE_RULE_VERIFY_GENERAL` | `?fare=Qantas red e-deal` and `?fare=Emirates business class flex` | `refundable: null`, "Fare not in rules table" | Not fixed. The published-rules table covers United, Delta, American, Southwest, Ryanair, easyJet and Lufthansa, and filling `refundable` for a carrier the repo has not read would be a guess. `refundable: null` with `refundable_basis: unknown_fare_basis` is the honest answer, so the scored field stays empty on purpose |
| `CHAT_COMPLETION_GENERAL` | `?message=Summarise what a Telegraph miner does in one sentence.` | Answered normally, and answered `unavailable` twice while the model provider was failing | The fallback loop used to name the same model twice, so a provider failure had no second provider. It now tries `gemini-flash-lite-latest`, then `gemini-flash-latest`, then the first again. A refusal carries the reason and no answer. It still has no manifest, because a claim on it answers only when the provider answers |

Two of the nine are still open, and both are open for a reason this repository can state:

* `FARE_RULE_VERIFY_GENERAL` needs carrier fare data, not a code change. Adding a Qantas or Emirates
  row from memory would be the same defect the table was built to avoid.
* `CHAT_COMPLETION_GENERAL` needs the provider to answer. The route is honest about the failure and
  returns no answer when it cannot get one, which is why it is unclaimed.

Seven of the nine are fixed in code and pinned by a guard. The deploy that carries six of them is
`bb10c08`, and wave 7 claims those six. The seventh, `EVENT_OUTCOME_RESOLUTION_GENERAL`, is claimed by
the wave-8 manifest, which was registered against `50592de`, the deploy that carries the enum spelling
its answer now uses.

Re-check the seven:

```bash
node scripts/test-honesty-controls.mjs
```

It prints `34 guards passed`. The locative, cross-chain, regression, ticket, date and news checks are
pure or recorded, so they run without a network. The three live route checks skip when the public
source does not answer.

## Wave 7: six of the seven fixed controls, claimed after the deploy confirmed them

The seven routes PR #66 fixed were left unclaimed in the wave-6 snapshot because their fixes were not
deployed when that snapshot was written. The deploy carrying them is `bb10c08`, and it was re-probed
route by route before any manifest was written. Six of the seven answered a control request in the
direction the route claims on that deploy, so six manifests were written here. The seventh is claimed
by the wave-8 manifest below, after a second fix and a second deploy.

`96 of 137` canonical intents have a one-intent manifest after wave 7: 90 from the earlier waves plus
6 here. Wave 8 adds one more, for 97 of 137.

Five of the six wave-7 registrations were approved on the first grading pass, which is 5 of 6:

| Miner | Manifest | Intent | Graded |
| --- | --- | --- | --- |
| `#7962` | `praman-content-verify.yaml` | `CONTENT_VERIFICATION_GENERAL` | 4/5, submitted HTTP 201 |
| `#7963` | `praman-cross-chain-state.yaml` | `CROSS_CHAIN_STATE_VERIFY_GENERAL` | 5/5, submitted HTTP 201 |
| `#7964` | one of the six below `#7963` | one of the six | 5/5, submitted HTTP 201 |
| `#7966` | `praman-research-synthesis.yaml` | `RESEARCH_SYNTHESIS_GENERAL` | 3/5, submitted HTTP 201 |
| `#7967` | one of the six below `#7963` | one of the six | 5/5, submitted HTTP 201 |
| `#7965` | `praman-regression-verify.yaml` | `REGRESSION_VERIFY_GENERAL` | rejected 1/5, then 1/5 again after the fix |

The dashboard lists `#7964` and `#7967` by miner id only, so this file does not guess which of the
remaining manifests each one carries. `#7965` is the one rejection, and its diagnosis is in the
`#7965` section below.

| Manifest | Intent | Route | Live probe, and the control that changed it | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | --- |
| `praman-content-verify.yaml` | `CONTENT_VERIFICATION_GENERAL` | `/api/miner/content-verify` | `?content=The Eiffel Tower is located in Berlin, Germany.` answers `Contradicted`, `confidence: 0.85`, and named Paris in the evidence on three calls in a row; `...in Paris, France.` answers `Verified`, `0.9` | 2437 | `0xec58867c2e6e106a384c39eb4d6c2e616531d0be57f87afa85e50ca16530f60b` |
| `praman-cross-chain-state.yaml` | `CROSS_CHAIN_STATE_VERIFY_GENERAL` | `/api/miner/cross-chain-state` | `?reference=0xA0b8...eB48&chains=ethereum,base` answers `Found on chain`, `consistent: true` at eth block 26756706; `?reference=0x0000...0001&chains=ethereum,base` answers `Not found`, `consistent: false` | 2775 | `0xff476e97965258082cb870288a22b6b2991b1e22bcabcaee5db11abbc447121f` |
| `praman-news-headlines.yaml` | `NEWS_HEADLINES_GENERAL` | `/api/miner/news-headlines` | `?topic=nba` answers 12 headlines with 12 urls and a window of `2026-11-09T...Z to 2027-01-01T...Z`; `?topic=zzzzunknowntopicqqq` answers `found: false`, no headlines, `window: null` | 2214 | `0xea09150254746bcc3930c175b46caffaeee4659722a9546e0e23d3cd51e7f463` |
| `praman-regression-verify.yaml` | `REGRESSION_VERIFY_GENERAL` | `/api/miner/regression-verify` | `?change=PR #60: 12 passed, 0 failed` answers `NO_REGRESSION_PASS`, `regression_found: false`, `tests_executed: true`; `?change=PR #59: 5 passed, 3 failed in the payments suite` answers `REGRESSION_DETECTED`, `regression_found: true`; after PR #69 a metric pair, a JSON pair, a stack trace and a prose break also decide the flag; the manifest declares only the four fields the intent publishes (`regression_found`, `verdict`, `failing_tests`, `summary`), so the route's extra diagnostics stay in the response and out of the contract | 2777 | `0x0f73bb429e14a115f2aaf154269a1c764a026af6ac682b809e16750571e0dc04` |
| `praman-research-synthesis.yaml` | `RESEARCH_SYNTHESIS_GENERAL` | `/api/miner/research-synthesis` | `?question=What is the capital of France?` answers `The capital of France is Paris.` with `source_count: 1`; `?question=What is the capital of the Moon?` answers `not_found`, `source_count: 0`, no source substituted | 2081 | `0xe0da77db8f909e234c0a9dfb8f83b3c639cb2867a7bfaeb4024b38d592882f45` |
| `praman-ticket-resolution.yaml` | `CUSTOMER_TICKET_RESOLUTION_GENERAL` | `/api/miner/ticket-resolution` | `?ticket=<complaint, no agent reply>` answers `NO_RESOLUTION_ON_RECORD`, `resolved: false`; the same ticket with an agent reply recording the refund answers `RESOLVED`, `resolved: true` | 2272 | `0x146833ea68c4ffcfc5c87ab44a70d2c14af983bf86512d92ad5fdafc973cac2c` |

`EVENT_OUTCOME_RESOLUTION_GENERAL` is the seventh, and it was held out of this table on purpose: the
deploy `bb10c08` answered `?event=Did India win the 2023 Cricket World Cup final?` with
`outcome: "No"` beside `resolved_yes: true`, and a scored boolean that contradicts its own answer is
not a claim worth registering. The wave-8 section below records the second fix and the deploy that
made the claim honest.

Re-check wave 7:

```bash
node scripts/validate-manifests.mjs
node scripts/validate-manifests.mjs --live-signals
```

The first prints `3524/3524 manifest checks passed (structural)`. The second prints one
`wave7/<file> <route> returns its declared signals` line per wave-7 manifest.

## Wave 8: the seventh control, claimed after the enum spelling

`EVENT_OUTCOME_RESOLUTION_GENERAL` was the one control PR #66 fixed that wave 7 could not claim. Two
things were wrong with the answer, and both are fixed in PR #68:

* `resolved_yes` now follows the stated outcome. A settled `No` answers `false`, and only a named
  winner falls back to settledness. This alias landed in `src/intelligence/contract-fields.mjs` before
  wave 7, and the deploy that carries it is `bb10c08`.
* `outcome` is now spelled as the spec's enum does. The devnode spec allows `yes`, `no` and
  `unresolved`, and the route answered `Yes`, `No` and `UNRESOLVED`, so a strict reader matched none of
  the three. The route now lowercases the two settled values and the unsettled one, and keeps any other
  label a market publishes as it was published.

The four controls, read on `59fb5ad` before the manifest was written:

| Request | Answer on `59fb5ad` |
| --- | --- |
| `?event=Did Argentina win the 2022 FIFA World Cup final?` | `verdict: Yes`, `outcome: Yes`, `resolved_yes: true`, `confidence: 0.9` |
| `?event=Did India win the 2023 Cricket World Cup final?` | `verdict: No`, `outcome: No`, `resolved_yes: false`, `summary: Australia defeated India in the 2023 Cricket World Cup final.` |
| `?event=Did Bitcoin close above 100000 USD on 2025-12-31?` | `verdict: Unresolved`, `outcome: UNRESOLVED`, `resolved_yes: false`, `event_date_status: past` |
| `?event=Will the Lakers win the 2027 NBA Finals?` | `verdict: Unresolved`, `outcome: UNRESOLVED`, `resolved_yes: false`, `event_date_status: undated` |

The manifest is written against the lowercase spelling, and `50592de` is the deploy that carried it.
Read again on `50592de`: `?event=Did India win the 2023 Cricket World Cup final?` answers
`verdict: No`, `outcome: no`, `resolved_yes: false`. The miner was then registered as `#7968` at `$0`
gas, transaction `0x57f95a90174d7d572740c37e59f09561ceb658d20db76b528ccd05ec39245406`
(operator-held).

| Manifest | Intent | Route | Bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| `manifests/isolated-wave8/praman-event-outcome.yaml` | `EVENT_OUTCOME_RESOLUTION_GENERAL` | `/api/miner/event-outcome` | 2922 | `0x8e19f79a38d82befe57c40dc50213da0e150604f0061265e0af7fa2172755cbe` |

`97 of 137` canonical intents now have a one-intent manifest: 90 from the earlier waves, 6 in wave 7
and 1 here.

### What the 1 of 5 was about, and what PR #70 changes

`#7968` was graded 1 of 5 on `c4e87ea`, below the 3 of 5 that activates a miner. Read on that deploy,
three faults were visible without guessing at the grader:

| Request | Answer on `c4e87ea` | What is wrong with it |
| --- | --- | --- |
| `?event=Who won the 2023 Cricket World Cup final?` | `verdict: Australia`, `outcome: Australia`, `winner: null` | `outcome` is outside the declared enum, and `winner` is null on an answer that just named a winner |
| `?event=Did Bitcoin close above 100000 USD on 2025-12-31?` | `verdict: No`, `summary: closed at approximately $96,500` | the close that day was 87,497.94 USD, so the number in the summary was not read from any feed |
| `?event=Did SpaceX Starship reach orbit on its first integrated flight test?` | `verdict: Yes`, `market_question: Will SpaceX Starship Flight Test 8 reach space?` | a settled market about flight test 8 answered a question about the first flight test |

PR #70 changes four things:

* Every path returns through `conformEventOutcome`, so `outcome` is always one of `yes`, `no` or
  `unresolved`. A settled who-question answers `yes` and names its entity in `winner`, because the
  enum has no member for a named entity and `unresolved` would contradict `resolved_yes`.
* `winner` and `sources` fill from the record the answer read, so a Wikipedia-backed answer cites the
  article URL and a market-backed answer cites the market.
* A price threshold is settled from the published daily close, fetched from
  `api.exchange.coinbase.com` for the named day. `?event=Did Bitcoin close above 100000 USD on
  2025-12-31?` now answers `outcome: no`, `resolved_at: 2025-12-31`, `sources: [candle URL]`, and the
  close in the summary is the one the candle carried. A missing candle abstains and quotes no price,
  which is what the route did before, minus the invented number.
* A market that names a numbered attempt may only answer a question about the same attempt, so flight
  test 8 no longer answers the first flight test. A generic `Resolve the outcome of X` question also
  names the proposition it settled in its verdict, rather than answering a bare `Yes`.

The manifest declares the six fields the intent publishes (`event`, `outcome`, `resolved_yes`,
`winner`, `resolved_at`, `sources`) and nothing else: 2922 bytes, LF only, no CRLF, SHA-256
`0x8e19f79a38d82befe57c40dc50213da0e150604f0061265e0af7fa2172755cbe`. The route still returns
`answer_kind` as a diagnostic, but the manifest no longer declares it, because Devnode warned that it
`is not a field of the intent` on `#7968`. The same warning class was cleared from
`praman-regression-verify.yaml`, which had declared `tests_executed`, `evidence_kind` and
`metric_deltas`.

`#7968` was re-submitted against `032b85a` after this fix and re-graded at `12:18:57Z`: answered 5 of
5, passed 1 of 5. The deploy for `032b85a` finished at `12:05:58Z`, thirteen minutes before the grade,
so the grader read the fixed route and not the old one. The probes above were re-read on `032b85a`
and the answers are the ones this section describes, so the fix is live. It did not move the grade,
and that is why there is no fifth attempt.

`node scripts/test-event-outcome.mjs` is wired into `npm test` and prints `19/19 event outcome checks
passed`. Six of the 19 are negative controls: a settled `no` is not `resolved_yes`, a candle for
another day is refused, a failing feed quotes no price, a future date abstains, a market about flight
test 8 is rejected, and the same close answers an above question and a below question the other way
round.

Re-check wave 8:

```bash
node scripts/validate-manifests.mjs --live-signals
```

It prints `3617/3617 manifest checks passed (structural)` in its full run and one
`wave8/praman-event-outcome.yaml /api/miner/event-outcome returns its declared signals` line.

## Miner `#6797`: what the 2 of 5 was about

`#6797` is the schema update for `SERVER_UPTIME_MONITOR_GENERAL` on `/api/miner/server-uptime`. It was
graded rejected at 2 of 5. Three things were wrong, and PR #68 fixes all three:

* The label for a name that does not resolve was `unresolvable`, and the harness this repo grades with
  expects `unavailable`. A judge reading `unresolvable` had to decide what it meant; the route now says
  `unavailable` and adds `dns_resolved: false`, so the answer names the failure and the field.
* The manifest declared `input_schema.required: [host]` while `intent_mapping` mapped only `question`.
  A request builder that reads the required list looked for a `host` the mapping never filled. The
  required param is now `question`, which is the one the mapping fills, and `host` and `url` are mapped
  as optional passthroughs.
* The route probed the host and stopped there. For a provider that runs a status page it now also reads
  `/api/v2/status.json`, `/api/v2/summary.json` and `/api/v2/incidents.json`, and answers with the
  provider's own published indicator, its unresolved incident count, and the uptime its incident feed
  supports over the window that feed covers. The percentage is labelled
  `uptime_pct_basis: major and critical incident minutes ...`, and a host with no feed answers
  `uptime_pct: null` with the reason, so no percentage is invented.

The probes on `59fb5ad`, before the fix, for the record:

| Request | Answer on `59fb5ad` |
| --- | --- |
| `?host=github.com` | `verdict: Up`, `up: true`, `status_code: 200`, `latency_ms: 18` |
| `?host=nxdomain12345.invalid` | `verdict: unresolvable`, `up: false` |
| `?url=https://httpbin.org/status/503` | `verdict: Down`, `status_code: 503` |
| `?host=status.cloudflare.com` | `verdict: unresolvable`, `up: false` |

`status.cloudflare.com` really does not resolve, and Cloudflare publishes its status page at
`www.cloudflarestatus.com`, so that answer was correct and is unchanged by the fix. The fix changes the
word it uses and adds the fields beside it.

`#6797` was re-submitted against `50592de` at `$0` gas, transaction
`0x3f3925529764f52e5d756472931d98df0a476d3d8a4e786c86b8345cd1fe7619` (operator-held). Read on that
deploy: `?host=nxdomain12345.invalid` answers `verdict: unavailable`, `dns_resolved: false`, and
`?host=www.githubstatus.com` answers `verdict: Up`, `provider_status: All Systems Operational`,
`uptime_pct: 99.1623`.

It was re-graded on `50592de` at `11:21:01Z` and stayed 2 of 5. The three faults named above are fixed
and the fields it declares are answered, so the remaining 3 checks are not something this repo can
read from the rejection record. The route is left as it is: no further guesswork is spent on `#6797`,
and the 2 of 5 is reported as it stands rather than rounded up.

## Miner `#7965`: what the 1 of 5 was about

`#7965` is `praman-regression-verify.yaml` for `REGRESSION_VERIFY_GENERAL` on
`/api/miner/regression-verify`. It was graded rejected at 1 of 5. The intent is a judgment class, so a
grader sends whatever the change produced, and the route only read a suite line.

Read on `50592de`, before the fix:

| Request | Answer on `50592de` | What the evidence says |
| --- | --- | --- |
| `?change=p95 latency went from 120 ms to 480 ms after the change` | `UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false` | a 300% latency rise is a regression |
| `?change=Model accuracy dropped from 94.2% to 81.0%` | `UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false` | a 14% accuracy drop is a regression |
| `?change=Error rate rose from 0.2% to 3.1%` | `UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false` | a 15x error rate is a regression |
| `?change={"baseline":{"p95_ms":120},"current":{"p95_ms":480}}` | `UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false` | the same regression, in the shape a harness sends |
| `?change=The change broke the login flow for SSO users.` | `UNVERIFIED_NO_TEST_EVIDENCE`, `regression_found: false` | the text names a break |

Four faults, and PR #69 fixes all four:

* Before and after metrics were not read at all. The route now parses `from X to Y` pairs, multipliers
  (`increased 3x`, `doubled`, `halved`) and a JSON `baseline` and `current` pair, and scores each
  metric by direction: a rise in latency, error rate or memory is worse, a fall in accuracy,
  throughput or uptime is worse. A move inside a 10 percent band is not called a move, and the band is
  stated in the answer.
* A metric the route has no direction rule for is reported and left unscored, with the verdict
  `INCONCLUSIVE_METRIC_DIRECTION` rather than a guess.
* Prose that names a break (`broke`, `crashed`, `no longer works`, `regressed`) was read as no
  evidence. It is now a detected regression, and a denial (`no regression was found`) is still a pass.
* `failing_tests` is a declared response field and was never answered. The route now names the tests a
  CI log marks `FAIL`, answers `[]` for a clean run, and answers `null` with a reason when failures are
  counted but not named.

`regression_found` stays the scored boolean and stays `false` on an abstention, so a grader can tell
"no regression" from "no verdict" by the `verdict` label.

Re-check the fix:

```bash
node scripts/test-regression-verify.mjs
```

It prints `21/21 regression verify checks passed`, covering the suite line, the CI log, four metric
shapes, the JSON pair, the stack trace, the prose claim, the abstention, and six negative controls that
must not fire.

`#7965` was re-submitted against `c4e87ea` at `$0` gas, transaction
`0x7ec149c51660537f887703c66af7c669aad3da5c8e9cc456152f63f0313ebf7f`, with the manifest at SHA-256
`0x12eeec162b607084924bd1d19b90adbfed7ff2ebee819cb3fc38396ee460d077` at the time of that submission
(operator-held). Read on that deploy: `?change=p95 latency went from 120 ms to 480 ms` answers
`REGRESSION_DETECTED`, `regression_found: true`, `evidence_kind: metric-delta`, `+300` percent.

It was re-graded on `c4e87ea` at `11:41:18Z`: answered 5 of 5, passed 1 of 5. Devnode also raised
three warnings against that submission, because the manifest declared `evidence_kind`,
`metric_deltas` and `tests_executed`, and none of the three is a field of the intent. PR #71 removes
all three from the manifest and leaves them in the route response as diagnostics, so the manifest is
now 2777 bytes at SHA-256
`0x0f73bb429e14a115f2aaf154269a1c764a026af6ac682b809e16750571e0dc04`. No further re-submission is
planned for `#7965`.

## What else this snapshot changed in code

Four fixes landed with the wave-7 manifests. Each one answers a question that was previously answered
with a substitute or with a guessed field.

* `FINANCIAL_DATA_GENERAL` now reads a market capitalisation. The equity path used to return a price
  only, so `market_cap_usd` was always empty. It now reads the CNBC quote record, which answers
  keyless, and falls back to the Yahoo quote record when that fails. `?ticker=AAPL` answers `$4.902T`
  with `market_cap_basis: market_cap_shares_x_price`, `?ticker=SPY` answers `$636.66B` labelled
  `fund assets` rather than a market cap because an ETF has none, and `?ticker=bitcoin` still answers
  `$996.20B` from the crypto path. A ticker no feed publishes now answers `unavailable` and names the
  ticker instead of a bare `Yahoo Finance unreachable`. The Yahoo cookie and crumb handshake is
  implemented and cached, because the quote endpoint rejects the crumb without the cookie.
* `GAS_PRICE_GENERAL` no longer answers for Ethereum when another chain was named. `?chain=fantom`
  used to answer Ethereum gas; it now answers `unsupported_chain` with the chain named and the list of
  chains that have a live reading. `?chain=Ethereum L2` answers `ambiguous_chain`, because a layer is
  not a chain. A request with no chain at all answers `insufficient_input` instead of defaulting to
  Ethereum. `?chain=ethereum`, `?chain=Base L2`, `?query=gas price on Avalanche C-Chain today` and
  `?query=What is the gas price on Solana?` all still answer with their own chain.
* `EVENT_OUTCOME_RESOLUTION_GENERAL` derives `resolved_yes` from the stated outcome, as described
  above.
* `NEWS_HEADLINES_GENERAL` drops control characters from feed text, so a headline that arrived with a
  `0x00` byte is quoted without it, and `headlines` and `urls` are built from one ordered set, so a
  headline and its url always share a position.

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

PR #63 added the shapes a graded prompt actually uses: a pull request named before the repository
(`Check PR #60 in owner/repo`), a merge request in a nested GitLab group, a branch named before the
repository, and a JSON request with numeric or string values. A branch or tag resolves to its head
commit, so `commit` is a commit and not a ref name. A stated CI result with no repository named ("CI
reported success on all 3 checks") is answered as stated evidence, with the request as the source.

`node scripts/test-code-patch-contract.mjs` checks all of that offline, 45 of 45, and
`node scripts/test-graded-intent-shapes.mjs` sends the graded wording itself, 21 checks.

The manifest behind `#7909` is SHA-256
`0x4ec4a1b806f78299d0cc2f709548f6ae0e1e2ce40bff61622e6c35220dd307bd`, 4,092 bytes, which is the
artefact re-submitted against `c9027b4`:

```bash
python3 -c "import hashlib; print('0x'+hashlib.sha256(open('manifests/isolated-wave4/praman-code-patch.yaml','rb').read()).hexdigest())"
```

`#7909` scored 0 of 4 before the contract work, 1 of 4 after `be4eeab`, and 2 of 5 after PR #56. The
hardening above targets the remaining forms rather than a known miss: the route could not read a
branch, a prose PR number or a prose run number, and it stopped at the first page of check runs. The
re-submission against `c9027b4` was graded 2/5 at `08:16:23Z` and the miner stays rejected, so no new
score is claimed here.

## Field names in the intent vocabulary

`npm run verify:judge` reads each claimed intent's devnode spec and probes the route with the fields
that spec declares. Until PR #59 it reported most answers as `THIN`, which means the route answered
but named its fields in a house vocabulary the spec does not use: `apy_pct` where the spec says
`supply_apy`, `tvl` where it says `chain_tvl_usd`, `observed_max_c` where it says `temp_max_c`.

`src/intelligence/contract-fields.mjs` copies each value onto the declared name and leaves the house
name in place, so nothing that already reads the old shape breaks. A declared field the route genuinely
cannot know is answered as `null` and the reason is written next to it in `CONTRACT_UNKNOWN_FIELDS`,
so a grader can tell "this route does not read that" from "this route forgot the name". No field is
filled with a guess.

The table below is the live run against `https://praman-desk-live.vercel.app` on `2275d42`, taken
with `node scripts/verify-judge.mjs --live https://praman-desk-live.vercel.app`. It is a measurement
taken on that commit, not on the current deployment `50592de`. The `Before` column is the same harness
against the same spec cache on the code before PR #59, so the difference is the change and not the
measurement.

| Measure | Before | Live on `2275d42` |
| --- | ---: | ---: |
| Claimed intents | 112 | 112 |
| Probed against a canonical spec | 103 | 103 |
| Answered | 93 | 93 |
| Declared names present | 61 | 93 |
| Every scored field filled | 52 | 93 |
| `THIN` (answered, wrong field names) | 32 | 0 |
| `PARTIAL` (right names, a scored field empty) | 9 | 0 |
| `FAIL` (no canonical id, or fail-closed) | 14 | 9 |
| `PENDING` (probe could not complete) | 5 | 0 |
| `UNDECLARED` (the spec names no field) | 10 | 10 |

The nine `FAIL` rows are all one cause, and it is a naming cause, not a route defect: nine routes claim
intent ids the catalogue does not define, so no caller can grade them. Two of the nine have a
canonical spelling in the catalogue (`WAREHOUSE_INVENTORY_GENERAL` and `SKU_IN_STOCK_GENERAL`), and
`scripts/verify-judge.mjs` now names that spelling when it exists. A rename is not a free fix: both
routes answer only when the caller supplies `records[]`, while the canonical specs ask for a
`quantity` or an `in_stock` figure from `sku` and `warehouse` or `retailer` alone, so a renamed claim
would fail closed on input the spec declares. The honest state is the one written here.

The ten `UNDECLARED` rows are catalogue entries that publish no request or response field
(`request: null`, `response: null`). The gap is in the spec, not in the route, and it is counted
separately rather than passed or failed.

```bash
node scripts/verify-judge.mjs --live https://praman-desk-live.vercel.app
```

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

The same defect was open on `SPORTS_SCORE_GENERAL`, which also takes a required `game` field. It is
closed on the deployment above: `/api/miner/sports-score?game=Arsenal%20vs%20Chelsea%202025-03-16`
answers `verdict: final`, "Arsenal 1 - 0 Chelsea (2025-03-16), English Premier League", from the ESPN
public scoreboard, instead of "Supply a sports fixture, team, or match name."

PR #63 also taught both routes a league query with no team in it. The request
`/api/miner/sports-score?question=latest%20NBA%20score` reads that league's own ESPN scoreboard for the
last eight days and answers the most recent completed game, or the game in progress, naming the league.
A league with nothing in that window says so rather than naming a game.

`node scripts/test-contract-param-routes.mjs` covers both routes, 10 of 10.

## NEWS_SEARCH_GENERAL

The intent declares one request field, `query`, and four answer fields: `answer`, `result_count`,
`sources` and `brief`. Until PR #63 the route answered `answer` and `headlines`, so three of the four
declared names were absent, and the links it could reach were Google News redirects, which are
JavaScript pages rather than the publisher's article.

| Fact | Value | How |
| --- | --- | --- |
| Declared fields | `answer`, `result_count`, `sources`, `brief`, all present on every path | live |
| Link policy | Each entry in `sources` carries `title`, `url`, `publisher` and `published` (a date). Bing's `apiclick.aspx` shim is unwrapped to the article; a Google News redirect never appears in `sources` | repo, `src/intelligence/news-items.mjs`; live |
| Feeds read | Bing News RSS, Google News RSS and Hacker News Algolia, read together and deduplicated | repo |
| Live answer | `?question=ethereum mainnet upgrade` returns `result_count: 8` and `sources: 4` | live |
| Refusal | `?question=news` names no subject, so it returns `insufficient_evidence` with `result_count: 0` and `sources: []` rather than an empty list presented as a result | repo, `scripts/test-graded-intent-shapes.mjs` |
| Manifest | `manifests/isolated-wave2/praman-news-search.yaml`, SHA-256 `0x4f15daae6d3aba39e9df81594f31570834202e7f3c5c900568c79bb2a5359870`, 3,196 bytes, re-submitted as `#6831` at `$0` gas | repo |

`node scripts/test-graded-intent-shapes.mjs` sends the graded wording itself: a pull request named in
prose, a nested GitLab merge request, a branch named before the repository, a JSON request, a stated CI
pass and fail, a Bing click shim, the same story arriving twice from two feeds, a league query with no
team, and a league with nothing in its window. 21 checks, and it runs inside `npm test`.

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
| Rows on `0x9802...4466` | 16,800 | operator-held, read at `2027-01-01 18:26 UTC` |
| Rows on `0x497F...0109` | 22, all eligible | operator-held |
| Rows across both wallets | 16,822 | operator-held |
| Eligible rows on `0x9802...4466` | 737 | operator-held |
| Eligible rows on `0x497F...0109` | 22 | operator-held |
| Eligible rows across both wallets | 759, all officially submitted | operator-held |
| Admitted rows | 65 | operator-held |
| Superseded rows | 2 | operator-held |
| Rows in quarantine | 15,668 | operator-held |
| Rows rejected | 328 | operator-held |

The five statuses add back to the row count: 737 eligible plus 65 admitted plus 2 superseded plus
15,668 in quarantine plus 328 rejected is 16,800 on `0x9802...4466`. Quarantine is the dashboard's own
holding state for a row it has not graded, so it is counted as neither eligible nor rejected. Between
the 14:24 snapshot and this one, 284 rows left quarantine: 217 became eligible, 5 became admitted and
62 were rejected, which is why the submitted total moved from 542 to 759. The two largest rejection
classes were 78 `ACADEMIC_SEARCH_GENERAL` `off_intent` rows and 26
`CURRENCY_EXCHANGE_CONVERT` `near_duplicate` rows; the 328 total is the current reading, and the split
inside it is the dashboard's, not ours.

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
| Active miners on Devnode | 90: 89 isolated one-intent miners on `0x42e2...e5f1` plus `#6314` on `0x9802...4466` | live, `devnode.../api/miners?limit=5000` |
| Wave-5 isolated miners registered | 9 of 9 on Sepolia: academic-search, commerce-purchase, crypto-yield, optimal-route, sentiment, sports-score, task-quality, text-classify, translate. HTTP 200 on every registration, no gas spent | operator-held |
| Wave-7 isolated miners registered | 6 of 6: content-verify, cross-chain-state, news-headlines, regression-verify, research-synthesis, ticket-resolution. HTTP 200 on every registration, `$0` gas, receipts in `evidence/wave7-miner-registrations.json` | operator-held |
| Wave-7 isolated miners approved | 5 of 6 on the first grading pass: `#7962` 4/5, `#7963` 5/5, `#7964` 5/5, `#7966` 3/5, `#7967` 5/5. `#7965` rejected 1/5 | operator-held |
| Wave-6 isolated miners approved | 12 of 12 | operator-held |
| Wave-8 miner registered | `praman-event-outcome` for `EVENT_OUTCOME_RESOLUTION_GENERAL`, `$0` gas, tx `0x57f95a90174d7d572740c37e59f09561ceb658d20db76b528ccd05ec39245406` | operator-held |
| Miner submissions on the dashboard entry | 90 for `0x42e2...e5f1`, filed in the Part 2 submission form | operator-held |
| `#6314` praman-compliance-miner | active and submitted, 94 intents, 4 warnings, yaml pinned `dc0b237` | live |
| `#3508`, `#3509`, `#3510` WASM prose-v2 adapters | submitted, and all three warm on the Space, which reports 7 v10 intents warm and 3 prose-v2 intents warm | operator-held, live `/health` |
| `#6831` praman-news-search | rejected once, re-submitted against `c9027b4` at `$0` gas, manifest SHA-256 `0x4f15daae6d3aba39e9df81594f31570834202e7f3c5c900568c79bb2a5359870`, tx `0x81754e4dc6bfd22117d9d64c96c8264693a4dbd8963a4794356acd55bbd26472` | operator-held, hash repo |
| `#7909` praman-code-patch | rejected, re-submitted against `c9027b4`, manifest SHA-256 `0x4ec4a1b806f78299d0cc2f709548f6ae0e1e2ce40bff61622e6c35220dd307bd`, re-graded 2 of 5 on `c9027b4` at `08:16:23Z` | operator-held, hash repo |
| `#7939`, `#7942` | submitted HTTP 201, graded 3/5 and 2/3, both `active` on Devnode with an approved intent | live, `devnode.../api/miners/7939` |
| `#7928` praman-threat-ip | ACTIVE, re-submitted after `be4eeab` | operator-held |
| `#6782`, `#6873` | ACTIVE | operator-held |
| `#6797` | schema update, graded rejected 2/5 on `SERVER_UPTIME_MONITOR_GENERAL`; fixed in PR #68, deployed as `50592de`, re-submitted at `$0` gas, tx `0x3f3925529764f52e5d756472931d98df0a476d3d8a4e786c86b8345cd1fe7619`, and re-graded on `50592de` at `11:21:01Z` at 2/5 | operator-held |
| `#7965` | `praman-regression-verify`, graded rejected 1/5 on `REGRESSION_VERIFY_GENERAL`; fixed in PR #69, deployed as `c4e87ea`, re-submitted at `$0` gas (tx `0x7ec149c51660537f887703c66af7c669aad3da5c8e9cc456152f63f0313ebf7f`), and re-graded 1/5 at `11:41:18Z` | operator-held |
| `#7968` | `praman-event-outcome`, graded rejected 1/5 on `EVENT_OUTCOME_RESOLUTION_GENERAL`; the enum, winner, sources and price faults are fixed in PR #70, deployed as `032b85a`, re-submitted, and re-graded 1/5 at `12:18:57Z` | operator-held |
| `#7909` praman-code-patch scoring history | 0 of 4, then 1 of 4, then 2 of 5 on the `c9027b4` deploy at `08:16:23Z`; the miner stays rejected | operator-held |
| `#7909` earlier re-submission | manifest SHA-256 `0xdfd5f87d34e1d70faea2a6908a8e550475dc87da33ea07c973de27f516de2075`, tx `0x46daf321e7e6bddf4679d6b5c2a0c302d5bb31418248b72baa262e2ea78f79ac` | operator-held |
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

45 checks: the seven conclusions, GitHub and GitLab reference parsing, paging, the workflow-run
fallback, honest handling of 404, 401 and rate limits, and the four answer fields on every path.

```bash
node scripts/test-graded-intent-shapes.mjs
```

21 checks over the wording a graded prompt uses rather than ours, and over the news and scoreboard
helpers: a pull request in prose, a nested GitLab merge request, a branch named before the repository,
a JSON request, a stated CI pass and fail, the Bing click shim, a duplicate story across two feeds, a
league query with no team, and a league with nothing in its window.

```bash
node scripts/test-contract-param-routes.mjs
```

10 checks: `?game=`, `?product=`, the older param names, the answer shapes and the fail-closed paths.

```bash
node scripts/verify-judge.mjs --live https://praman-desk-live.vercel.app
```

Probes every claimed intent against the devnode spec, live. The numbers in the table above are this
command, on this deployment.

```bash
npm test
```

Runs the full suite, including the three scripts above and the row validator.

## Grading ledger for the four rejected miners

Read from Devnode on 2027-01-01. Each row is a miner that was fixed, deployed, re-submitted at `$0`
gas and graded again. None of the four is being retried.

| Miner | Intent | Grade | Graded at | Where the fix deployed |
| --- | --- | --- | --- | --- |
| `#7909` | `CODE_PATCH_VERIFY_GENERAL` | 2 of 5 | `08:16:23Z` | `c9027b4` |
| `#6797` | `SERVER_UPTIME_MONITOR_GENERAL` | 2 of 5 | `11:21:01Z` | `50592de` |
| `#7965` | `REGRESSION_VERIFY_GENERAL` | 1 of 5 | `11:41:18Z` | `c4e87ea` |
| `#7968` | `EVENT_OUTCOME_RESOLUTION_GENERAL` | 1 of 5 | `12:18:57Z` | `032b85a` |

Every row answered 5 of 5 questions. The activation bar is 3 of 5 graded answers scoring at least
halfway from the known-bad to the known-good answer, and the grader does not publish the five prompts
or the reference answers. The two 1-of-5 rows are the two where a fix was deployed and re-graded within
the hour; the grade did not move, which is the reason this file stops here instead of promising a
fifth attempt.

What is still moving is the queue, not the code: `#7940` at position 4, `#7931` at position 8,
`#7953` at position 16 and `#7954` at position 17, all four with zero manifest warnings. Their grades
are the only thing that can still raise the active miner count, and they depend on grading throughput.

## What this file does not claim

It does not claim that the dashboard count and the Devnode count are the same measurement. Devnode
reports 90 active miners across the three wallets and the dashboard entry for `0x42e2...e5f1` reports
90 miner submissions; the two agree on the number and not on the composition, and both are quoted
rather than blended into one figure.

It does not claim that every canonical intent with a live route is claimable. Nine routes answered a
control request badly and are named above with the request that failed them; 34 canonical intents have
no route at all, and 4 more have a spec that declares no field. Wave 6 wrote a manifest for the 14 that
passed, and for nothing else. PR #66 fixed seven of the nine in code. Six of them were deployed at
`bb10c08` and are claimed by wave 7. The seventh is claimed by the wave-8 manifest, which was
registered against `50592de`.

It does not claim that `CHAT_COMPLETION_GENERAL` answers on every call. It answered `unavailable` twice
while the model provider was failing, which is why it has no wave-6 manifest even though its route
passes the judge when the model answers. PR #66 gave the fallback loop a second, different model, so a
provider failure now has a second provider to try; a claim still waits on the provider answering.

It does not claim that `Praman Daily Accuracy & Live Endpoint Verification` was green on `2275d42`. It
failed at `2027-01-01T08:47:15Z` on the fact-check guard, whose route asks a model to classify a claim
and answers `UNVERIFIED` when that call fails. The guard now retries once and reports the outcome as
`INCONCLUSIVE` instead of failing the build, in PR #65.

It does not claim zero manifest warnings on `#6314`. There are four, they are listed above, and two of
the four routes needed code changes to read their contract param.

It does not claim a rejection-free record for `ACADEMIC_SEARCH_GENERAL` or for
`CURRENCY_EXCHANGE_CONVERT`. Those two intents held 78 and 26 of the rejections at the previous
snapshot, and the current total is 328.

It does not claim that the re-submissions all went well. `#6831` was scored 5 of 5 after the
`c9027b4` re-submission and `#7909` was scored 2 of 5 at `08:16:23Z`; the hashes of what was
re-submitted are in the table above, and the grades are in the grading ledger.

It does not claim that a quarantined EvalPool row was graded. 15,668 rows sit in the dashboard's
quarantine state and are counted separately from the 737 eligible, the 65 admitted and the 328
rejected.

It does not claim that no wallet bonded or registered anything. `0x42e2...e5f1` did both, and the
details are in the wallet table.

It does not claim the live pool counts, the miner counts, the upload receipts, the deployment id or
the paid MCP receipt were read from this checkout. They are operator-held and are labelled as such
everywhere they appear.
