# Part 2 submission drafts

Ready-to-paste text for the four places the submission has to land. Drafted by an AI agent
(OpenHands) for the operator to review and post. Every number here also appears in
`docs/part2-submission-facts.md`, where each one is labelled repo-verifiable, live, or operator-held.

Rules this file follows:

* No number that is not in the facts file.
* No em dashes, no emoji, ASCII only.
* Operator-held figures are named as operator-held inside the text, so a judge reading the post knows
  which claims they can re-run and which they cannot.
* All three related wallets are disclosed together, as one team, in every draft.
* Nothing here has been posted.

One placeholder is left: `[DISCORD_HANDLE]`. The Space and Anjoman URLs are filled in.

---

## 1. `telegraphprotocol/bounties` #266, final `/submit` comment

Post at https://github.com/telegraphprotocol/bounties/issues/266. Paste as one comment.

```
/submit

Praman Desk, final Part 2 state. Everything below is live or reproducible from the repo.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
Runbook: https://github.com/VishAlgoDev/praman-desk/blob/main/JUDGE.md
Evaluator Space: https://karadakash1-praman-sanctions-evaluator.hf.space (10 of 10 intents warm)

Wallets, one team. All three are mine and all three are disclosed here.
0x98021b20Efdb7ae2C57366010a6E0fDE207b4466 primary: CLI, EvalPool uploads, evaluator adapters,
  miner #6314, and the address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1 Anjoman embedded wallet: 77 isolated miners indexed
  (61 active and submitted, 13 pending, 3 rejected). It registered the 9 wave-5 isolated miners,
  bonded and registered the 28 wave-4 isolated miners, made 3 schema updates (#6782, #6797, #6873),
  and re-submitted #7909 and #7928. The #7909 and #7928 re-submissions were funded with 2.50
  testUSDC from 0x9802...4466, tx 0xcf5efb92... #7909 has since cleared rejected and is pending
  re-validation; #7939 and #7942 go back in once the production deploy of the current commit
  finishes.
0x497FF1bE8cc0C95A7a14165A4999768C47fc0109 secondary EvalPool identity: 22 eligible rows, and the
  seller counterparty in the escrow receipts.

CODE_PATCH_VERIFY_GENERAL now matches the intent spec, which asks for "Repository and commit, pull
request or CI run to check" and answers with conclusion, passed, commit and pipeline on a 256 byte
request field. The route reads GitHub and GitLab records by reference: Actions runs, jobs, pull
requests, commits, branches and tags, merge requests, pipelines, plus owner/repo@sha and prose forms
like "owner/repo PR 42" and "owner/repo run 12345". Check runs are read page by page and a truncated
list is reported pending, never passed. When a commit has no check runs, the Actions runs for that
head sha are read next. 404 answers neutral with passed false; 401, 403 and 429 answer neutral and
name the status.
Verified live on the deployed commit:
/api/miner/code-patch?patch=<commit URL of 96c40c6>
returns conclusion success, passed true, commit 96c40c60da4791b4157736258a6c812c17f4f9cc, pipeline
.../actions/runs/53077829551/job/164360272787. #7909 went 0 of 4, then 1 of 4, then 2 of 5, and the
remaining gaps were reference forms the route could not read, which is what the hardening above adds.

EvalPool
16,871 verified rows on disk across six batches, zero duplicate prompts, truth equal to the chosen
side and full provenance on every row. Live: 16,800 rows on 0x9802...4466 and 22 eligible on
0x497F...0109, 16,822 in total (pool figures read from the dashboard, operator-held). 4 admitted,
471 eligible, 139 rejected: 78 ACADEMIC_SEARCH_GENERAL
off_intent and 26 CURRENCY_EXCHANGE_CONVERT near_duplicate, with the rest read as rejected at the
current snapshot. Wave 6 shipped 5 of 6 files, accepted
2,900, duplicate 0, rejected 0; the FX file was held back because those 26 rejections came from
sending one prompt sentence with a different date. The cause is measured and the fix is in the repo:
12 conversion phrasings, varying amounts, and the share of near-identical pairs falls from 16.4
percent to 1.42 percent. Re-check: node scripts/check-fx-prompt-diversity.mjs

Miner
#6314 praman-compliance-miner is active with 94 supported intents. It is not warning free: the
Devnode miner page reports 4 warnings, all of the form "route has no field for required param". Two
of those routes needed code changes and have them now: game-result reads ?game= instead of answering
"No fixture supplied", and product-authenticity answers the product, verdict, authentic and evidence
fields the intent names. The warnings themselves clear only when miner.yaml declares those params,
which is the next change.

Buyer side
/api/ledger reports 32 paid calls and $0.30 spent. One call on 2027-01-01 went through the official
client @telegraphprotocol/telegraph-protocol-mcp@2.4.5 to independent miner 6597
(bc-s2p2-fx-frankfurter) for FX_NOW_EUR at rate 0.94473, cost_usd 0.01, receipt
0x531e8222a56bd6f6e648ba42feea7a82a47a7d4dd0d509a162e4e280c3cdeebe, signal
0x0100d29a9a766c6de4ba44be3888c544444b51ea51fc3731936a1c1b80ca53fc (operator-held).

Evaluator adapters
Three prose-v2 MiniCheck deltas are published in release part2-prose-v1 and registered on Sepolia as
#3508, #3509 and #3510, all three warm on the Space. docs/part2-prose-adapters.md lists the SHA-256
and Keccak-256 of each package. One family, INVOICE_LEDGER_RECONCILE, is excluded because its unseen
OOD accuracy fell, and that is written down rather than hidden.

Full test suite: npm test exits 0. 97/97 test manifest checks, 2277/2277 manifest checks,
16,871/16,871 rows sound, 44/44 code patch contract, 10/10 contract param routes, 6/6 FX prompt
diversity, 15/15 threat ip, 6/6 Part 2 date checks, 6/6 doc claim checks.
```

---

## 2. `anjoman.ai/dashboard/apps` submission narrative

Paste into the narrative or description field at https://anjoman.ai/dashboard/apps. If the form caps
length, drop section 6 first, then section 5.

```
Praman Desk is a fail-closed pre-payment verification layer for autonomous agents, DAO treasuries and
cross-border procurement. Before funds move it runs deterministic WASM invoice math, sanctions and
registry checks, Solana pre-signature guards, and Telegraph miner intelligence over 99 HTTP routes and
39 keyless MCP tools.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
Dashboard: https://anjoman.ai/dashboard/apps
Evaluator Space: https://karadakash1-praman-sanctions-evaluator.hf.space

1. What a judge can run in five minutes
- https://praman-desk-live.vercel.app/api/miner/code-patch?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F96c40c60da4791b4157736258a6c812c17f4f9cc
  reads the live GitHub Actions check runs for that commit and returns conclusion success, passed true,
  the exact commit and the pipeline URL. This is the intent's own contract: conclusion, passed, commit,
  pipeline, on a 256 byte request field, so the input is a reference and not a diff.
- https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156
  returns EXPOSED with malicious false, from four independent feeds, and says which feed saw what.
- https://praman-desk-live.vercel.app/api/miner/web-search?query=telegraph%20protocol%20hackathon
  returns the Season II close date, the four tracks and the prize pool.
- https://praman-desk-live.vercel.app/api/ledger
  shows 32 paid calls and $0.30 spent, with the miner id and settlement for each call.
- https://karadakash1-praman-sanctions-evaluator.hf.space/health
  shows 10 of 10 intents warm, 7 v10 and 3 prose-v2, with the foundation hash.

2. Miner
#6314 praman-compliance-miner is active on Devnode with 94 supported intents.
https://devnode.telegraphprotocol.com/api/miners/6314
It is not warning free. The page reports 4 warnings of the form "route has no field for required
param". Two of those routes were real defects and are fixed at the route level: game-result now reads
?game= instead of answering "No fixture supplied", and product-authenticity now answers the product,
verdict, authentic and evidence fields the intent names. The warnings clear when miner.yaml declares
the params, which is queued and disclosed rather than papered over.

3. EvalPool
16,871 verified rows across six batches, zero duplicate prompts, truth equal to the chosen side and
full provenance on every row. Periods and pages never overlap between batches. Live: 16,800 rows on
0x9802...4466 and 22 eligible on 0x497F...0109, 16,822 in total (dashboard figures, operator-held).
4 admitted, 471 eligible, 139 rejected: 78 ACADEMIC_SEARCH_GENERAL off_intent and 26 CURRENCY_EXCHANGE_CONVERT near_duplicate.
Those 26 came from sending one prompt sentence with a different date on it. The measurement and the
fix are in the repo: 12 conversion phrasings with varying amounts drop the share of near-identical
pairs from 16.4 percent to 1.42 percent.
The rows are reproducible: node scripts/validate-evalpool-rows.mjs prints 16871/16871 rows are sound,
and node scripts/build-evalpool-wave6.mjs rebuilds the newest batch from the upstream APIs.

4. Evaluator adapters
Three prose-v2 MiniCheck deltas are published as release part2-prose-v1 and registered on Sepolia as
#3508, #3509 and #3510. Each family's sealed test, OOD delta, margin and package hash are in
docs/part2-prose-adapters.md. One family is excluded because its unseen OOD accuracy fell, and that is
recorded rather than omitted.

5. Buyer side of the market
/api/ledger reports 32 paid calls and $0.30 spent. On 2027-01-01 one paid call went through the
official client @telegraphprotocol/telegraph-protocol-mcp@2.4.5 to another operator's miner, 6597
(bc-s2p2-fx-frankfurter), for FX_NOW_EUR at rate 0.94473 and cost_usd 0.01, with receipt and signal
hashes recorded. Paying a competing miner is the part of this market that is easiest to fake and
hardest to fake well, so the receipt is quoted with its hashes.

6. Wallets, declared as one team
0x98021b20Efdb7ae2C57366010a6E0fDE207b4466 is the primary: CLI, EvalPool uploads, evaluator adapters,
miner #6314, and the address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1 is the Anjoman embedded wallet. It registered 68 isolated
miners (61 active, 5 pending, 2 rejected), bonded and registered the 28 wave-4 isolated miners, made 3
schema updates (#6782, #6797, #6873), and re-submitted #7909 and #7928. Those two re-submissions were
funded with 2.50 testUSDC from 0x9802...4466, tx 0xcf5efb92...
0x497FF1bE8cc0C95A7a14165A4999768C47fc0109 is the secondary EvalPool identity, with 22 eligible rows,
and the seller counterparty in the escrow receipts.
All three addresses are mine, they are one team, and they are listed here so the registry, the ledger
and the escrow receipts reconcile against one operator.

7. What is not claimed
No score, no rank, and no rejection-free record. The 104 rejections are named above, 78 for
ACADEMIC_SEARCH_GENERAL and 26 for CURRENCY_EXCHANGE_CONVERT. The live pool counts, the miner counts,
the upload receipts, the deployment id and the paid MCP receipt are operator-held snapshots, not
values a judge can re-derive from the repo, and they are labelled that way in
docs/part2-submission-facts.md.
```

---

## 3. Discord `#showcase` update

Refreshes the stale 2026-11-22 Part 1 post. Discord caps a message at 2,000 characters; this draft is
1,926 characters including the code block fences. Post as a new message in the same thread so the
correction is visible, then edit the old post to point at it.

```
Part 2 update, Praman Desk. Replaces the Nov 22 Part 1 post.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
Space: https://karadakash1-praman-sanctions-evaluator.hf.space (10/10 warm)

Three things to run now:

1. Code patch verification reads real CI, not a diff.
/api/miner/code-patch?patch=<commit URL> returns conclusion, passed, commit and pipeline for a live
GitHub or GitLab record: runs, jobs, PRs, commits, branches, MRs, pipelines. A 404 answers neutral with
passed false, so it never reports a pass it did not read.

2. Threat IP reputation, four feeds.
/api/miner/threat-ip?ip=45.33.32.156 -> EXPOSED, malicious false.

3. Buyer side, not just seller side.
/api/ledger -> 32 paid calls, $0.30 spent. One call on 2027-01-01 went through the official
telegraph-protocol MCP client to another operator's miner (6597) for FX_NOW_EUR at rate 0.94473.

EvalPool: 16,871 verified rows on disk, 16,822 live across two wallets (dashboard figures), 34
admitted, 437 eligible, 104
rejected: 78 academic off_intent, 26 currency convert near_duplicate. Those 26 were one prompt
sentence with a different date; the fix is measured, 12 phrasings, near-identical pairs down from
16.4% to 1.42%.

Miner #6314: active, 94 intents, 4 open warnings. Two of those routes needed code changes and have
them: game-result now reads ?game=, product-authenticity answers product, verdict, authentic,
evidence.

Wallets, one team, all three:
0x9802...4466 primary (CLI, EvalPool, adapters, #6314, ledger)
0x42e2...e5f1 Anjoman embedded (68 isolated miners, 28 bonded in wave 4, 3 schema updates, #7909 and
#7928 re-submissions, funded with 2.50 testUSDC from 0x9802...4466)
0x497F...0109 secondary EvalPool (22 eligible rows)

npm test exits 0: 2277/2277 manifest, 16871/16871 rows sound, 44/44 code patch contract, 10/10
contract param routes.

Questions and bug reports welcome. [DISCORD_HANDLE]
```

---

## 4. Three minute demo, shot list

Screen recording, 1080p, no voice-over required if the captions carry the text. Every URL below was
read on 2027-01-01 and returned what the caption says.

| Time | Shot | URL or action | Caption |
| --- | --- | --- | --- |
| 0:00 | Title card | none | "Praman Desk. Pre-payment verification for agents. 18c1d12, live on Vercel." |
| 0:08 | Live code-patch, commit reference | `https://praman-desk-live.vercel.app/api/miner/code-patch?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F96c40c60da4791b4157736258a6c812c17f4f9cc` | "The intent asks for a repository and commit. The route reads the real GitHub Actions check runs." |
| 0:28 | Same answer, fields highlighted | same page, highlight `conclusion`, `passed`, `commit`, `pipeline` | "conclusion success, passed true, commit 96c40c60da47, pipeline URL. The 256 byte request field means the input is a reference, never a diff." |
| 0:45 | Failure honesty | `...?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F0000000000000000000000000000000000000000` | "A commit that does not exist answers neutral with passed false and names HTTP 404. It never guesses a pass." |
| 1:00 | Threat IP | `https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156` | "EXPOSED, malicious false, four feeds named. Shodan saw exposed services, no feed called it malicious, and the answer says both." |
| 1:15 | Web search | `https://praman-desk-live.vercel.app/api/miner/web-search?query=telegraph%20protocol%20hackathon` | "Season II close date, four tracks, prize pool, from a live read." |
| 1:30 | Buyer ledger | `https://praman-desk-live.vercel.app/api/ledger` | "32 paid calls, $0.30 spent. This is our wallet paying other operators, not other operators paying us." |
| 1:48 | Paid MCP receipt | terminal: `npx @telegraphprotocol/telegraph-protocol-mcp@2.4.5` call for FX_NOW_EUR, then the receipt hash | "One call through the official client to miner 6597 at rate 0.94473. Receipt 0x531e8222, signal 0x0100d29a." |
| 2:05 | Miner page | `https://devnode.telegraphprotocol.com/api/miners/6314` | "Active, 94 intents, and four warnings shown on screen. Two of those routes needed code changes and now read their contract param." |
| 2:20 | EvalPool validation | terminal: `node scripts/validate-evalpool-rows.mjs` | "16,871 rows, zero duplicates across six batches, truth equal to the chosen side on every row." |
| 2:32 | FX diversity | terminal: `node scripts/check-fx-prompt-diversity.mjs` | "This is why 26 rows were rejected as near duplicates, and this is the measured fix: 16.4 percent down to 1.42 percent." |
| 2:45 | Test suite | terminal: `npm test` tail | "2277 manifest checks, 44 contract checks, 10 route checks, exit 0." |
| 2:58 | Close | title card with repo, live URL and Space URL | "Repo, runbook, facts file. Numbers a judge can re-run are marked; operator-held numbers are marked as such." |

Recording notes:

* Run `npm test` before recording so the tail in the test shot is from the same commit as the URL bar.
* Shot 4 needs a 40 zero commit. It returns 404 fast and does not need a repo that exists.
* Do not cut away from the four answer fields in shot 2. They are the whole argument.
* Keep the four warnings visible for at least three seconds in the miner shot. Cutting them makes the
  honesty claim in the close look staged.
* Do not put a wallet address on screen without the other two. They are disclosed as a set.

## 5. Things to check before posting anything

1. `[DISCORD_HANDLE]` is filled in.
2. The `#266` comment goes on the issue, not on a PR, and the account posting it is the operator's.
3. The Discord message is posted as a new message and the Nov 22 post is edited to link to it, so the
   stale Part 1 claims stop circulating on their own.
4. The `0xcf5efb92...` transaction is written out in full from the receipt. It is quoted here as a
   prefix because that is how it was reported.
5. Every draft lists all three wallets. If a fourth address was ever used, add it to the same sentence
   in all four drafts before posting.
6. Nothing in this file has been posted. Posting is the operator's call.
