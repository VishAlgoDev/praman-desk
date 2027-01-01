# Part 2 submission drafts

Ready-to-paste text for the places the submission has to land. Drafted by an AI agent (OpenHands) for
the operator to review and post. Every number here also appears in `docs/part2-submission-facts.md`,
where each one is labelled repo-verifiable, live, or operator-held.

Rules this file follows:

* No number that is not in the facts file.
* No em dashes, no emoji, ASCII only.
* Operator-held figures are named as operator-held inside the text, so a judge reading the post knows
  which claims they can re-run and which they cannot.
* All three related wallets are disclosed together, as one team, in every draft.
* Nothing here has been posted.

Live state these drafts describe: `main` at `87ffa8a` (squash merge of PR #72), production deployment
`dpl_FU33rySdMZ5L3hMjTpBzYuzxSMKP` built with the local Vercel CLI and aliased to
`praman-desk-live.vercel.app`. The Part 2 recording and its captions are published as the
`part2-demo-v1` release, so the link survives a redeploy.

---

## 1. `telegraphprotocol/bounties` #266, final `/submit` comment

The comment itself is `docs/part2-submit-comment-final.md`. It is the single copy: post that file's
code block at https://github.com/telegraphprotocol/bounties/issues/266 as one comment. It names the
three wallets as one team, cites the live URLs, and ends with a 60-second verification block. It is not
duplicated here, because two copies of a paste-ready comment drift apart and one of them ends up wrong.

---

## 2. `anjoman.ai/dashboard/apps` submission narrative

Paste into the narrative or description field at https://anjoman.ai/dashboard/apps. If the form caps
length, drop section 6 first, then section 5.

```
Praman Desk is a fail-closed pre-payment verification layer for autonomous agents, DAO treasuries and
cross-border procurement. Before funds move it runs deterministic WASM invoice math, sanctions and
registry checks, Solana pre-signature guards, and Telegraph miner intelligence over 99 HTTP routes and
39 keyless MCP tools.

Live: https://praman-desk-live.vercel.app (commit c4e87ea, deployment dpl_HTfSvKM8XcPC5BhJr7xV9ZTt5bxY)
Repo: https://github.com/VishAlgoDev/praman-desk
Dashboard: https://anjoman.ai/dashboard/apps
Evaluator Space: https://karadakash1-praman-sanctions-evaluator.hf.space

1. What a judge can run in five minutes
- https://praman-desk-live.vercel.app/api/miner/code-patch?question=Check%20PR%20%2360%20in%20VishAlgoDev/praman-desk
  reads the live GitHub Actions check runs for that pull request and returns conclusion success,
  passed true, commit f0c60fa28469 and the pipeline URL. This is the intent's own contract: conclusion,
  passed, commit, pipeline, on a 256 byte request field, so the input is a reference and not a diff.
- https://praman-desk-live.vercel.app/api/miner/news-search?question=ethereum%20mainnet%20upgrade
  returns answer, result_count 8, sources and brief, with every source a publisher article URL.
- https://praman-desk-live.vercel.app/api/miner/sports-score?question=latest%20NBA%20score
  returns verdict final, Phoenix Suns 121, New York Knicks 102, 2027-01-01, read from that league's own
  scoreboard.
- https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156
  returns EXPOSED with malicious false, from four independent feeds, and says which feed saw what.
- https://praman-desk-live.vercel.app/api/ledger
  shows 32 paid calls and $0.30 spent, with the miner id and settlement for each call.
- https://karadakash1-praman-sanctions-evaluator.hf.space/health
  shows 7 v10 intents warm and 3 prose-v2 intents warm, with the foundation hash.

2. Miner
#6314 praman-compliance-miner is active on Devnode with 94 supported intents and is submitted.
https://devnode.telegraphprotocol.com/api/miners/6314
It is not warning free. The page reports 4 warnings of the form "route has no field for required
param". Two of those routes were real defects and are fixed at the route level: game-result now reads
?game= instead of answering "No fixture supplied", and product-authenticity now answers the product,
verdict, authentic and evidence fields the intent names. The warnings clear when miner.yaml declares
the params, which is queued and disclosed rather than papered over.

3. EvalPool
16,871 verified rows across six batches, zero duplicate prompts, truth equal to the chosen side and
full provenance on every row. Periods and pages never overlap between batches. Live on 0x9802...4466:
16,800 rows, which is 737 eligible, 65 admitted, 2 superseded, 15,668 in quarantine and 328 rejected.
Live on 0x497F...0109: 22 rows, all eligible. Submitted: 759 eligible rows across the two wallets
(dashboard figures, operator-held, read at 18:26 UTC). The 284 rows that left quarantine since the
14:24 snapshot became 217 eligible, 5 admitted and 62 rejected.
328 rejected, of which the two largest classes were 78 ACADEMIC_SEARCH_GENERAL off_intent rows and 26
CURRENCY_EXCHANGE_CONVERT near_duplicate rows.
Those 26 came from sending one prompt sentence with a different date on it. The measurement and the
fix are in the repo: 12 conversion phrasings with varying amounts drop the share of near-identical
pairs from 16.4 percent to 1.42 percent.
The rows are reproducible: node scripts/validate-evalpool-rows.mjs prints 16871/16871 rows are sound,
and node scripts/build-evalpool-wave6.mjs rebuilds the newest batch from the upstream APIs.

4. Evaluator adapters
Three prose-v2 MiniCheck deltas are published as release part2-prose-v1
(https://github.com/VishAlgoDev/praman-desk/releases/tag/part2-prose-v1) and registered on Sepolia as
#3508, #3509 and #3510. All three are submitted and all three are warm on the Space. Each family's
sealed test, OOD delta, margin and package hash are in docs/part2-prose-adapters.md. One family is
excluded because its unseen OOD accuracy fell, and that is recorded rather than omitted.

5. Buyer side of the market
/api/ledger reports 32 paid calls and $0.30 spent. On 2027-01-01 one paid call went through the
official client @telegraphprotocol/telegraph-protocol-mcp@2.4.5 to another operator's miner, 6597
(bc-s2p2-fx-frankfurter), for FX_NOW_EUR at rate 0.94473 and cost_usd 0.01, with receipt and signal
hashes recorded. Paying a competing miner is the part of this market that is easiest to fake and
hardest to fake well, so the receipt is quoted with its hashes.

6. Wallets, declared as one team
0x98021b20Efdb7ae2C57366010a6E0fDE207b4466 is the primary: CLI, EvalPool uploads, evaluator adapters,
miner #6314, and the address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1 is the Anjoman embedded wallet. 89 active isolated
miners sit on it on Devnode, and the dashboard entry filed for it lists 90 miner submissions. It registered the 9 wave-5, 28 wave-4, 14 wave-6 and 6 wave-7 isolated miners, made
3 schema updates (#6782, #6797, #6873), re-submitted #6831, #7909 and #7928, re-submitted the 2
wave-6 rejections #7950 and #7952, registered the wave-8 event-outcome miner, re-submitted #6797
against 50592de, re-submitted #7965 against c4e87ea, and registered the wave-8 miner against 032b85a.
12 of 12 wave-6 miners were approved and 5 of 6 wave-7 miners were: #7962 at 4 of 5, #7963 at 5 of 5,
#7964 at 5 of 5, #7966 at 3 of 5 and #7967 at 5 of 5. #7965 was graded 1 of 5 on the regression route,
its fix merged as c4e87ea, and it was re-submitted at $0 gas and re-graded 1 of 5 at 11:41:18Z. #7968,
the wave-8 event-outcome miner, was graded 1 of 5, fixed in PR #70, deployed as 032b85a, re-submitted
and re-graded 1 of 5 at 12:18:57Z. #6797 was re-graded on 50592de and stayed 2 of 5, and #7909 stayed
2 of 5 on c9027b4. All four grades are reported as they came back, and no further blind retry is
planned. Four miners are queued and ungraded: #7940 at position 4, #7931 at position 8, #7953 at
position 16 and #7954 at position 17, all four with zero manifest warnings.
0x497FF1bE8cc0C95A7a14165A4999768C47fc0109 is the secondary EvalPool identity, with 22 eligible rows,
and the seller counterparty in the escrow receipts.
All three addresses are mine, they are one team, and they are listed here so the registry, the ledger
and the escrow receipts reconcile against one operator.

7. What is not claimed
No score, no rank, and no rejection-free record. The 328 rejections and the 15,668 quarantined rows are
named above. #7939 and #7942 are active on Devnode with approved intents, so they are counted. The live pool counts, the
miner counts, the upload receipts, the deployment id and the paid MCP receipt are operator-held
snapshots, not values a judge can re-derive from the repo, and they are labelled that way in
docs/part2-submission-facts.md.
```

---

## 3. Discord `#showcase` update

Refreshes the stale 2026-11-22 Part 1 post. Discord caps a message at 2,000 characters; this block is
1940 including the fences. Post as a new message in the same thread so the correction is visible, then
edit the old post to point at it.

```
Part 2 update, Praman Desk. Replaces the Nov 22 Part 1 post.

Live: https://praman-desk-live.vercel.app (87ffa8a)
Repo: https://github.com/VishAlgoDev/praman-desk
Space: https://karadakash1-praman-sanctions-evaluator.hf.space (7 v10 + 3 prose-v2 warm)
Video: https://github.com/VishAlgoDev/praman-desk/releases/download/part2-demo-v1/praman-s2-part2.mp4

Three things to run now:

1. Code patch reads real CI, not a diff.
/api/miner/code-patch?question=Check PR #60 in VishAlgoDev/praman-desk returns conclusion, passed,
commit and pipeline from live Actions runs, jobs, PRs, commits, branches and MRs. A 404 answers
neutral with passed false.

2. News search answers with publisher links.
/api/miner/news-search?question=ethereum mainnet upgrade -> result_count 8, real article URLs, no
aggregator redirects.

3. Buyer side, not just seller side.
/api/ledger -> 32 paid calls, $0.30 spent. One call went through the official telegraph-protocol MCP
client to another operator's miner (6597) for FX_NOW_EUR at rate 0.94473.

EvalPool: 759 eligible rows (737 on 0x9802, 22 on 0x497F) out of 16,871 verified on disk.

Miners: 90 active on Devnode (89 isolated plus #6314), 4 rejected and 4 queued, neither counted. Wave 6
approved 12 of 12, wave 7 5 of 6. #6314: 94 intents, 58 approved, 25 rejected, 11 inconclusive, 4 warnings. Grades came back as
they came back: #7909 2 of 5, #6797 2 of 5, #7965 1 of 5, #7968 1 of 5 after its fix deployed. No
further blind retries. Four queued and ungraded: #7940, #7931, #7953, #7954.

Wallets, one team: 0x9802...4466 primary (CLI, EvalPool, adapters, #6314, ledger), 0x42e2...e5f1
Anjoman embedded (the 89 active miners), 0x497F...0109 secondary EvalPool (22 eligible rows).

npm test exits 0: 111/111 test manifest, 3524/3524 manifest, 16871/16871 rows, 45/45 code patch,
34/34 honesty guards, 21/21 regression verify, 19/19 event outcome.

Questions and bug reports welcome. [DISCORD_HANDLE]
```

---

## 4. Three minute demo, shot list

Screen recording, 1080p, no voice-over required if the captions carry the text. Every URL below was
read on 2027-01-01 against the production app and returned what the caption says. Production is
`5e88e20`, which differs from the `032b85a` build these were read on only in docs and manifests, so a
recording made now shows the same answers.

| Time | Shot | URL or action | Caption |
| --- | --- | --- | --- |
| 0:00 | Title card | none | "Praman Desk. Pre-payment verification for agents. 5e88e20, live on Vercel." |
| 0:08 | Live code-patch, pull request in prose | `https://praman-desk-live.vercel.app/api/miner/code-patch?question=Check%20PR%20%2360%20in%20VishAlgoDev/praman-desk` | "The intent asks for a repository and commit, pull request or CI run. The route reads the real GitHub Actions checks for that pull request." |
| 0:28 | Same answer, fields highlighted | same page, highlight `conclusion`, `passed`, `commit`, `pipeline` | "conclusion success, passed true, commit f0c60fa, pipeline URL. The 256 byte request field means the input is a reference, never a diff." |
| 0:45 | Failure honesty | `...?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F0000000000000000000000000000000000000000` | "A commit that does not exist answers neutral with passed false and names HTTP 404. It never guesses a pass." |
| 1:00 | News search | `https://praman-desk-live.vercel.app/api/miner/news-search?question=ethereum%20mainnet%20upgrade` | "Eight results, four publisher links, no aggregator redirect. Three feeds were read; one thinning out is a coverage gap, not an answer." |
| 1:15 | Scoreboard | `https://praman-desk-live.vercel.app/api/miner/sports-score?question=latest%20NBA%20score` | "A league with no team named reads that league's own scoreboard: Suns 121, Knicks 102." |
| 1:30 | Threat IP | `https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156` | "EXPOSED, malicious false, four feeds named. Shodan saw exposed services, no feed called it malicious, and the answer says both." |
| 1:45 | Buyer ledger | `https://praman-desk-live.vercel.app/api/ledger` | "32 paid calls, $0.30 spent. This is our wallet paying other operators, not other operators paying us." |
| 2:00 | Paid MCP receipt | terminal: `npx @telegraphprotocol/telegraph-protocol-mcp@2.4.5` call for FX_NOW_EUR, then the receipt hash | "One call through the official client to miner 6597 at rate 0.94473. Receipt 0x531e8222, signal 0x0100d29a." |
| 2:15 | Miner page | `https://devnode.telegraphprotocol.com/api/miners/6314` | "Active, 94 intents, and four warnings shown on screen. Two of those routes needed code changes and now read their contract param." |
| 2:30 | Judge, live | terminal: `node scripts/verify-judge.mjs --live https://praman-desk-live.vercel.app` | "93 of 103 probed intents carry the declared names and every scored field. Ten more have no published spec, and nine claim ids the catalogue does not define; both are on the screen." |
| 2:40 | EvalPool validation | terminal: `node scripts/validate-evalpool-rows.mjs` | "16,871 rows, zero duplicates across six batches, truth equal to the chosen side on every row." |
| 2:50 | FX diversity | terminal: `node scripts/check-fx-prompt-diversity.mjs` | "This is why 26 rows were rejected as near duplicates, and this is the measured fix: 16.4 percent down to 1.42 percent." |
| 2:58 | Close | title card with repo, live URL and Space URL | "Repo, runbook, facts file. Numbers a judge can re-run are marked; operator-held numbers are marked as such." |

Recording notes:

* Run `npm test` before recording so the tail in the test shot is from the same commit as the URL bar.
* Shot 4 needs a 40 zero commit. It returns 404 fast and does not need a repo that exists.
* Do not cut away from the four answer fields in shot 2. They are the whole argument.
* Keep the four warnings visible for at least three seconds in the miner shot. Cutting them makes the
  honesty claim in the close look staged.
* Do not put a wallet address on screen without the other two. They are disclosed as a set.

## 5. The Part 2 recording, published

The 3 minute recording from section 4 is published as the `part2-demo-v1` release asset, and every
place that used to hold a slot now links it:

| Slot | Where | What it links |
| --- | --- | --- |
| README front door | the line that begins `Part 2 walkthrough:` | the release asset, with its byte count and the caption file |
| JUDGE.md header | the line that begins `Part 2 walkthrough:` | the same asset and captions |
| `/submit` comment | the `Demo video` and `Captions` lines in the fenced block | the same asset and captions |
| facts file | the `Demo video` row in the production table | the same asset and captions |
| Discord post | the `Video:` line in the fenced block | the same asset, re-measured against the 2,000 character limit |

It is a release asset rather than a file in the deployment, so a redeploy does not take it down. The
two Part 1 recordings are labelled as Part 1 and are not offered as this walkthrough.

## 6. Things to check before posting anything

1. `[DISCORD_HANDLE]` is filled in.
2. The `#266` comment goes on the issue, not on a PR, and the account posting it is the operator's.
   Post the block from `docs/part2-submit-comment-final.md`, not a copy of it.
3. The Discord message is posted as a new message and the Nov 22 post is edited to link to it, so the
   stale Part 1 claims stop circulating on their own.
4. The `0xcf5efb92...` transaction behind the `#7928` re-submission is written out in full from the
   receipt. It is quoted here as a prefix because that is how it was reported.
5. Every draft lists all three wallets. If a fourth address was ever used, add it to the same sentence
   in all drafts before posting.
6. The EvalPool counts move whenever the dashboard re-grades rows. Re-read the live pool table in
   `docs/part2-submission-facts.md` immediately before posting, and update the drafts to match it.
7. Nothing in this file has been posted. Posting is the operator's call.
