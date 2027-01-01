# Final /submit comment for telegraphprotocol/bounties #266

Drafted by an AI agent (OpenHands) for the operator to review and post. Nothing here has been posted.
Every number in this file also appears in `docs/part2-submission-facts.md`, where each one is labelled
repo-verifiable, live, or operator-held.

Rules this comment follows:

* ASCII only, no em dashes, no emoji.
* No number that is not in the facts file.
* All three wallets are disclosed together, as one team, in the same section.
* Operator-held figures are named as operator-held, so a judge knows what can be re-read from a URL
  and what cannot.
* No score, no rank and no rejection-free claim.

Post at https://github.com/telegraphprotocol/bounties/issues/266 as one comment.

The Part 2 recording is published as the `part2-demo-v1` release asset and the fenced block above links
it. It is a release asset rather than a deployment file, so a redeploy does not take it down. The two
Part 1 recordings are not a substitute for it.

---

```
/submit

Praman Desk, Part 2 final state. One team, three wallets, all three disclosed below. Every number here
is live at a URL, reproducible with one command in the repo, or labelled as an operator-held snapshot.

Live: https://praman-desk-live.vercel.app
  commit 87ffa8a547e8bc114c60d3c6f7a65a1646e5fbe8, deployment dpl_FU33rySdMZ5L3hMjTpBzYuzxSMKP
Demo video (3m 00s, 1080p, captioned, a release asset so it survives a redeploy):
  https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/praman-s2-part2.mp4
Captions (WebVTT):
  https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/s2-part2.en.vtt
Capability dossier (24 distinct intents, one live route each):
  https://github.com/VishAlgoDev/praman-desk/blob/main/docs/part2-capability-dossier.md
Repo: https://github.com/VishAlgoDev/praman-desk
Runbook: https://github.com/VishAlgoDev/praman-desk/blob/main/JUDGE.md
Facts and sources: https://github.com/VishAlgoDev/praman-desk/blob/main/docs/part2-submission-facts.md
Evaluator Space: https://karadakash1-praman-sanctions-evaluator.hf.space/health
Adapters release: https://github.com/VishAlgoDev/praman-desk/releases/tag/part2-prose-v1
X post: https://x.com/vishal_karad/status/2138854859176837500

1. Wallets, one team
All three addresses belong to one operator (VishAlgoDev) and are listed together so the registry, the
ledger and the escrow receipts reconcile.

0x98021b20Efdb7ae2C57366010a6E0fDE207b4466
  Primary. CLI, EvalPool uploads, evaluator adapters, miner #6314, and the address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1
  Anjoman embedded wallet. 89 active isolated miners on Devnode, and 90 miner submissions on the
  dashboard entry filed for this wallet. It registered the 9 wave-5, 28 wave-4, 14
  wave-6 and 6 wave-7 isolated miners, made 3 schema updates (#6782, #6797, #6873), re-submitted
  #6831, #7909 and #7928, re-submitted the 2 wave-6 rejections #7950 and #7952, registered the
  wave-8 event-outcome miner, re-submitted #6797 against 50592de, re-submitted #7965 against
  c4e87ea, and registered the wave-8 miner against 032b85a. Four miners are still queued: #7940 at
  position 4, #7931 at position 8, #7953 at position 16 and #7954 at position 17, all four with zero
  manifest warnings.
0x497FF1bE8cc0C95A7a14165A4999768C47fc0109
  Secondary EvalPool identity: 22 eligible rows, and the seller counterparty in the escrow receipts.

2. Miners
90 active miners on Devnode in total: 89 isolated one-intent miners on 0x42e2...e5f1 plus #6314 on
0x9802...4466. Four miners were graded and rejected and four are queued, and neither group is counted
in the 90. Wave 6 was approved 12 of 12 and wave 7 5 of 6: #7962 at 4 of 5, #7963 at
5 of 5, #7964 at 5 of 5, #7966 at 3 of 5 and #7967 at 5 of 5. #7965 was graded 1 of 5 on the
regression route, its fix merged as c4e87ea, and it was re-submitted at $0 gas and re-graded 1 of 5
at 11:41:18Z. #7968, the wave-8 event-outcome miner, was graded 1 of 5, fixed in PR #70, deployed as
032b85a, re-submitted, and re-graded 1 of 5 at 12:18:57Z. Both grades are reported as they came back.
#6314 praman-compliance-miner is active on Devnode with 94 supported intents and is submitted:
https://devnode.telegraphprotocol.com/api/miners/6314
It is not warning free. The miner page reports 4 warnings of the form "route has no field for required
param": GAME_RESULT_GENERAL, PRODUCT_AUTHENTICITY_GENERAL, MEDIA_AUTHENTICITY_CHECK_GENERAL and
FARE_RULE_VERIFY_GENERAL. Two of those were real route defects and are fixed at the route level:
game-result now reads ?game= instead of answering "No fixture supplied", and product-authenticity
answers the product, verdict, authentic and evidence fields the intent names. The warnings clear only
when miner.yaml declares those params, which is a separate change and is disclosed rather than hidden.

#3508, #3509 and #3510 are the three WASM prose-v2 evaluator adapters. All three are submitted and all
three are warm on the Space, which reports 7 v10 intents warm and 3 prose-v2 intents warm, with
prose_v2_errors empty.

Three isolated miners were submitted after the c9027b4 deploy and graded, and one was re-submitted
and rejected again:
  #6831 praman-news-search, 5 of 5, submitted HTTP 201, 0 gas, tx
    0x81754e4dc6bfd22117d9d64c96c8264693a4dbd8963a4794356acd55bbd26472,
    manifest SHA-256 0x4f15daae6d3aba39e9df81594f31570834202e7f3c5c900568c79bb2a5359870
  #7939 praman-academic-search, 3 of 5, submitted HTTP 201
  #7942 praman-optimal-route, 2 of 3, submitted HTTP 201
  #7909 praman-code-patch, graded 2 of 5 on the c9027b4 deploy at 08:16:23Z and stays rejected,
    manifest SHA-256 0x4ec4a1b806f78299d0cc2f709548f6ae0e1e2ce40bff61622e6c35220dd307bd
Every re-submission at $0 gas and every grade that came back, in one place:
  #7909 CODE_PATCH_VERIFY_GENERAL 2 of 5, graded 08:16:23Z, fix deployed as c9027b4
  #6797 SERVER_UPTIME_MONITOR_GENERAL 2 of 5, graded 11:21:01Z, fix deployed as 50592de
  #7965 REGRESSION_VERIFY_GENERAL 1 of 5, graded 11:41:18Z, fix deployed as c4e87ea
  #7968 EVENT_OUTCOME_RESOLUTION_GENERAL 1 of 5, graded 12:18:57Z, fix deployed as 032b85a
Every one answered 5 of 5 questions; activation needs 3 of 5 graded answers scoring at least halfway
from the known-bad to the known-good answer, and the five prompts and the reference answers are not
published. No further blind retry is planned for any of the four. The only thing that can still raise
the active count is the queue, and that depends on grading throughput, not on code.
Devnode reports #7939 and #7942 active with an approved intent, so both are counted in the 90. The
dashboard entry for 0x42e2...e5f1 lists 90 miner submissions; the two counts agree on the number and
not on the composition, and both are quoted rather than blended.

3. EvalPool
On disk in the repo: 16,871 verified rows across six batches, no duplicate prompts, truth equal to the
chosen side and full provenance (source_kind, source_url, observed_at, response_sha256) on every row.
Live on 0x9802...4466: 16,800 rows, read at 18:26 UTC. The dashboard's five states add back to that
number: 737 eligible, 65 admitted, 2 superseded, 15,668 in quarantine, 328 rejected. Live on
0x497F...0109: 22 rows, all eligible. Submitted: 759 eligible rows, 737 on 0x9802...4466 and 22 on
0x497F...0109, which is 217 more than the 14:24 snapshot because 284 rows left quarantine: 217
became eligible, 5 were admitted and 62 were rejected. The live pool counts are operator-held
snapshots from the dashboard, not values a judge can re-derive from the repo.
The two largest rejection classes were 78 ACADEMIC_SEARCH_GENERAL off_intent rows and 26
CURRENCY_EXCHANGE_CONVERT near_duplicate rows. Those 26 came from sending one prompt sentence with a
different date on it. The cause is measured and the fix is in the repo: 12 conversion phrasings with
varying amounts drop the share of near-identical pairs from 16.4 percent to 1.42 percent.

4. The graded intents
CODE_PATCH_VERIFY_GENERAL
  /api/miner/code-patch?question=Check%20PR%20%2360%20in%20VishAlgoDev/praman-desk
  returns conclusion success, passed true, commit f0c60fa28469343cddd56555db05690f4280ee26 and the
  live pipeline URL .../actions/runs/53097343740/job/164422212475. The route reads GitHub and GitLab
  records by reference: Actions runs, jobs, pull requests, commits, branches, tags, merge requests and
  pipelines, including a pull request or branch named before the repository. Check runs are read page
  by page and a truncated list is reported pending, never passed. A 404 answers neutral with passed
  false, and 401, 403 and 429 answer neutral and name the status.
NEWS_SEARCH_GENERAL
  /api/miner/news-search?question=ethereum%20mainnet%20upgrade
  returns answer, result_count 8, sources 4 and brief. Every source in sources is the publisher's own
  article URL with a publisher and a date, not an aggregator redirect. Bing, Google News and Hacker
  News feeds are read together and deduplicated, so one feed thinning out is a coverage gap rather
  than an answer with no link in it. A query that names no subject returns insufficient_evidence with
  result_count 0 rather than an empty list presented as a result.
GAME_RESULT_GENERAL and SPORTS_SCORE_GENERAL
  /api/miner/sports-score?question=latest%20NBA%20score reads that league's own ESPN scoreboard and
  returns Phoenix Suns 121, New York Knicks 102, 2027-01-01. A league query with no team in it is now
  answered from the scoreboard; a league with nothing in the window says so instead of naming a game.
  /api/miner/sports-score?game=Arsenal%20vs%20Chelsea%202025-03-16 returns Arsenal 1 - 0 Chelsea.

5. Judge run, live
node scripts/verify-judge.mjs --live https://praman-desk-live.vercel.app
  112 claimed intents, 103 probed against a canonical spec, 93 answered
  93 carry the declared field names, 93 carry every scored field
  0 THIN, 0 PARTIAL, 0 PENDING
  9 FAIL, all one cause: nine routes claim intent ids the catalogue does not define, so no caller can
    grade them (WAREHOUSE_INVENTORY, SKU_IN_STOCK, MINING_INTELLIGENCE_GENERAL,
    MULTI_MINER_DISCREPANCY_ARBITRATION, AUSTRALIAN_SOCI_CONTEXT, CASCADE_IMPACT_MODEL,
    CYBER_INCIDENT_BRIEF, FORECAST_CALIBRATION, INFRA_DEPENDENCY_GRAPH)
  10 UNDECLARED, all catalogue entries that publish no request or response field

6. Buyer side of the market
/api/ledger reports 32 paid calls and $0.30 spent from 0x9802...4466, each with the miner id and the
settlement. One call on 2027-01-01 went through the official client
@telegraphprotocol/telegraph-protocol-mcp@2.4.5 to another operator's miner, 6597
(bc-s2p2-fx-frankfurter), for FX_NOW_EUR at rate 0.94473, cost_usd 0.01, receipt
0x531e8222a56bd6f6e648ba42feea7a82a47a7d4dd0d509a162e4e280c3cdeebe and signal
0x0100d29a9a766c6de4ba44be3888c544444b51ea51fc3731936a1c1b80ca53fc (operator-held).

7. Verify this in 60 seconds
  a. curl -s "https://praman-desk-live.vercel.app/api/miner/code-patch?question=Check%20PR%20%2360%20in%20VishAlgoDev/praman-desk"
     expectation: conclusion success, passed true, a commit sha and a pipeline URL
  b. curl -s "https://praman-desk-live.vercel.app/api/miner/news-search?question=ethereum%20mainnet%20upgrade"
     expectation: result_count 8, sources with publisher article URLs, brief present
  c. curl -s "https://praman-desk-live.vercel.app/api/miner/sports-score?question=latest%20NBA%20score"
     expectation: verdict final, two teams, two scores, a date
  d. curl -s https://karadakash1-praman-sanctions-evaluator.hf.space/health
     expectation: ok true, stage ready, 7 v10 intents warm and 3 prose-v2 intents warm
  e. curl -s https://devnode.telegraphprotocol.com/api/miners/6314
     expectation: active, 94 supported intents, 4 warnings
  f. git clone https://github.com/VishAlgoDev/praman-desk && cd praman-desk && npm install && npm test
     expectation: exit 0, including 111/111 test manifest checks, 3524/3524 manifest checks,
     16871/16871 rows sound, 45/45 code patch contract, 21 graded intent shape checks,
     10/10 contract param routes, 16/16 wave 3 honesty guards, 34/34 honesty control guards,
     21/21 regression verify checks, 19/19 event outcome checks, 6/6 FX diversity, 6/6 doc claim
     checks

8. What is not claimed
No score, no rank, no rejection-free record. The 328 rejections and the 15,668 quarantined rows are
named above. #7909 was graded 2 of 5 after the c9027b4 deploy and stays rejected. #6797 was graded 2
of 5 on the server-uptime route, re-submitted after its fix deployed, and re-graded on 50592de at
11:21:01Z at 2 of 5; it is reported as it stands and no further cycles are spent on it. #7965 was
graded 1 of 5 on the regression route, fixed, re-submitted on c4e87ea and re-graded 1 of 5 at
11:41:18Z. #7968 was graded 1 of 5 on the event outcome route, fixed in PR #70, deployed as 032b85a,
re-submitted and re-graded 1 of 5 at 12:18:57Z. Four miners are queued and ungraded, so they are not
counted as active: #7940, #7931, #7953 and #7954. The live pool counts, the miner counts, the upload
receipts, the deployment id and the paid MCP receipt are operator-held snapshots, not values a judge
can re-derive from the repo. The four miner warnings stay
open until miner.yaml declares the four contract params. Nine routes with a declared contract answered
a control request badly and are named, with the request, in docs/part2-submission-facts.md; none of
them is claimed in wave 6. Seven of the nine are fixed in code in PR #66 and pinned by
scripts/test-honesty-controls.mjs; a route fix counts when it is deployed, so six of them are claimed
in wave 7 on the bb10c08 deploy and the seventh is claimed by the wave-8 manifest, which was
registered against 50592de after the enum spelling deployed. That claim was graded 1 of 5 twice: once
as registered, and once after PR #70 fixed the enum, the winner, the sources and the price path from
the published daily close. The route answers correctly on 032b85a when read by hand, and the grade did
not move, so the claim is reported at 1 of 5 rather than argued with. The manifests for #7965 and
#7968 now declare only the fields their intents publish; Devnode had warned that both declared extra
output fields that the intent does not define, and those warnings are cleared in PR #71.

Wallets again, so nothing is buried: 0x9802...4466, 0x42e2...e5f1, 0x497F...0109. One team.
```
