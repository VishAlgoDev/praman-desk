# Part 2 submission drafts

Ready-to-paste text for the four places the submission has to land. Drafted by an AI agent
(OpenHands) for the operator to review and post. Every number here also appears in
`docs/part2-submission-facts.md`, where each one is labelled repo-verifiable, live, or operator-held.

Rules this file follows:

* No number that is not in the facts file.
* No em dashes, no emoji, ASCII only.
* Operator-held figures are named as operator-held inside the text, so a judge reading the post knows
  which claims they can re-run and which they cannot.
* Nothing here has been posted.

Placeholders are written in square brackets and must be filled before posting. There are three:
`[SPACE_URL]`, `[ANJOMAN_APP_URL]`, `[DISCORD_HANDLE]`.

---

## 1. `telegraphprotocol/bounties` #266, final `/submit` comment

Post at https://github.com/telegraphprotocol/bounties/issues/266. Paste as one comment.

```
/submit

Praman Desk, final Part 2 state. Everything below is live or reproducible from the repo.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
Runbook: https://github.com/VishAlgoDev/praman-desk/blob/main/JUDGE.md

What changed in the last three merges
1. 96c40c6 (PR #56) CODE_PATCH_VERIFY_GENERAL now matches the intent spec. The spec asks for
   "Repository and commit, pull request or CI run to check" and answers with conclusion, passed,
   commit and pipeline, with the request field capped at 256 bytes, so the reference is the input and
   a diff cannot be. The route now parses GitHub and GitLab references (Actions run, job, PR, commit,
   MR, pipeline, project, plus owner/repo@sha) and reads the real record through the public APIs.
   404, 401 and rate limits answer neutral with passed false and name the status. Inline diffs remain
   the fallback. Verified live on the deployed commit:
   /api/miner/code-patch?patch=<commit URL of 96c40c6>
   returns conclusion success, passed true, commit 96c40c60da4791b4157736258a6c812c17f4f9cc,
   pipeline .../actions/runs/53077829551/job/164360272787, "All 2 check runs finished with success".
2. edf3fbc (PR #55) and be4eeab (PR #54) fixed THREAT_IP_REPUTATION_GENERAL and WEB_SEARCH_GENERAL,
   and made code-patch read a diff out of a prose question.

EvalPool
16,871 verified rows on disk across six batches, zero duplicate prompts, truth equal to the chosen
side on every row, provenance with source, URL, timestamp and response hash on every row. The live
pool reports 13,900 rows, 28 admitted, 437 eligible, and 78 rejections that are all
ACADEMIC_SEARCH_GENERAL off_intent, with zero rejections on every other intent. Waves 4, 5 and 6
carry no ACADEMIC_SEARCH_GENERAL row.
Re-check: node scripts/validate-evalpool-rows.mjs

Miner
#6314 praman-compliance-miner is active with 94 supported intents. It is not warning free: the
Devnode miner page reports 4 warnings, all of the form "route has no field for required param". Two
of them are real route defects, game-result ignores ?game= and product-authenticity ignores
?product=, both fail closed. That is the next fix and it needs a miner.yaml change, so it is not in
this submission.

Buyer side
/api/ledger reports 32 paid calls and $0.30 spent from 0x98021b20Efdb7ae2C57366010a6E0fDE207b4466.
One call on 2027-01-01 went through the official client
@telegraphprotocol/telegraph-protocol-mcp@2.4.5 to independent miner 6597
(bc-s2p2-fx-frankfurter) for FX_NOW_EUR at rate 0.94473, cost_usd 0.01. Receipt and signal hashes are
operator-held: 0x531e8222a56bd6f6e648ba42feea7a82a47a7d4dd0d509a162e4e280c3cdeebe and
0x0100d29a9a766c6de4ba44be3888c544444b51ea51fc3731936a1c1b80ca53fc.

Evaluator adapters
Three prose-v2 MiniCheck deltas are published in release part2-prose-v1 and registered on Sepolia as
#3508, #3509 and #3510. docs/part2-prose-adapters.md lists the SHA-256 and Keccak-256 of each
package. One family, INVOICE_LEDGER_RECONCILE, is excluded because its unseen OOD accuracy fell, and
that is written down rather than hidden.

Wallets, one team
0x98021b20Efdb7ae2C57366010a6E0fDE207b4466 is the miner operator and the address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1 is the secondary, email-sponsored identity. Both are mine
and both are disclosed here. If any earlier address appears in older posts, it is the same team and I
will correct it on request.

Full test suite: npm test exits 0. 93/93 test manifest checks, 2277/2277 manifest checks, 16,871/16,871
rows sound, 15/15 code patch evidence, 34/34 code patch contract, 15/15 threat ip, 6/6 Part 2 date
checks, 6/6 doc claim checks.
```

---

## 2. `anjoman.ai/dashboard/submit` narrative

Paste into the narrative or description field. If the form caps length, drop section 5 first, then
section 4.

```
Praman Desk is a fail-closed pre-payment verification layer for autonomous agents, DAO treasuries and
cross-border procurement. Before funds move it runs deterministic WASM invoice math, sanctions and
registry checks, Solana pre-signature guards, and Telegraph miner intelligence over 99 HTTP routes and
39 keyless MCP tools.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
App: [ANJOMAN_APP_URL]
Evaluator Space: [SPACE_URL]

1. What a judge can run in five minutes
- https://praman-desk-live.vercel.app/api/miner/code-patch?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F96c40c60da4791b4157736258a6c812c17f4f9cc
  reads the live GitHub Actions check runs for that commit and returns conclusion success, passed true,
  the exact commit and the pipeline URL. This is the intent's own contract: conclusion, passed, commit,
  pipeline, with a 256 byte request field, so the input is a reference and not a diff.
- https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156
  returns EXPOSED with malicious false, from four independent feeds, and says which feed saw what.
- https://praman-desk-live.vercel.app/api/miner/web-search?query=telegraph%20protocol%20hackathon
  returns the Season II close date, the four tracks and the prize pool.
- https://praman-desk-live.vercel.app/api/ledger
  shows 32 paid calls and $0.30 spent, with the miner id and settlement for each call.

2. Miner
#6314 praman-compliance-miner is active on Devnode with 94 supported intents.
https://devnode.telegraphprotocol.com/api/miners/6314
It is not warning free. The page reports 4 warnings of the form "route has no field for required
param", and two of them are real: game-result ignores ?game= and product-authenticity ignores
?product=, so both fail closed when a grader sends the contract param name. The fix needs a miner.yaml
change, so it is queued and disclosed rather than papered over.

3. EvalPool
16,871 verified rows across six batches, zero duplicate prompts, truth equal to the chosen side on
every row, and provenance carrying source, URL, observed timestamp and response hash on every row.
Periods and pages never overlap between batches. The live pool reports 13,900 rows, 28 admitted, 437
eligible, and 78 rejections that are all ACADEMIC_SEARCH_GENERAL off_intent, with zero rejections on
every other intent. Waves 4, 5 and 6 contain no ACADEMIC_SEARCH_GENERAL row.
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
0x98021b20Efdb7ae2C57366010a6E0fDE207b4466 is the primary contributor, the miner operator and the
address on the live ledger.
0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1 is the secondary, email-sponsored identity.
Both addresses are mine, they are one team, and neither has moved funds, bonded, or registered
anything as part of this submission. Every merge in this round was docs, data and route code.

7. What is not claimed
No score, no rank, no rejection-free record for ACADEMIC_SEARCH_GENERAL. The 78 rejections are named
above. The live pool counts, the miner counts, the upload receipts, the Vercel deployment id and the
paid MCP receipt are operator-held snapshots, not values a judge can re-derive from the repo, and they
are labelled that way in docs/part2-submission-facts.md.
```

---

## 3. Discord `#showcase` update

Refreshes the stale 2026-11-22 Part 1 post. Discord caps a message at 2,000 characters; this draft is
1,694 characters including the code block fences. Post as a new message in the same thread so the
correction is visible, then edit the old post to point at it.

```
Part 2 update, Praman Desk. This replaces the Nov 22 post, which described Part 1.

Live: https://praman-desk-live.vercel.app
Repo: https://github.com/VishAlgoDev/praman-desk
Runbook: JUDGE.md in the repo

Three things a judge can run right now:

1. Code patch verification reads real CI, not a diff.
/api/miner/code-patch?patch=<commit URL>
returns conclusion, passed, commit and pipeline for a live GitHub or GitLab record. 404, 401 and rate
limits answer neutral with passed false, so it never reports a pass it did not read.

2. Threat IP reputation answers with four feeds and no em dashes.
/api/miner/threat-ip?ip=45.33.32.156 -> EXPOSED, malicious false.

3. Buyer side, not just seller side.
/api/ledger -> 32 paid calls, $0.30 spent. One call on 2027-01-01 went through the official
telegraph-protocol MCP client to another operator's miner (6597, bc-s2p2-fx-frankfurter) for FX_NOW_EUR
at rate 0.94473, cost_usd 0.01.

EvalPool: 16,871 verified rows across six batches, zero duplicate prompts, truth equal to the chosen
side on every row. Live pool: 13,900 rows, 28 admitted, 437 eligible. 78 rejections, all
ACADEMIC_SEARCH_GENERAL off_intent, zero on every other intent.

Miner #6314 is active with 94 intents and 4 open warnings. Two of them are real defects, game-result
ignores ?game= and product-authenticity ignores ?product=. Both fail closed. Queued, not hidden.

npm test exits 0: 2277/2277 manifest checks, 16871/16871 rows sound, 34/34 code patch contract checks.

Wallets, one team: 0x9802...4466 (primary, miner, ledger) and 0x42e2...e5f1 (secondary). No funds
moved, nothing bonded, nothing registered in this round.

Questions and bug reports welcome. [DISCORD_HANDLE]
```

---

## 4. Three minute demo, shot list

Screen recording, 1080p, no voice-over required if the captions carry the text. Every URL below was
read on 2027-01-01 and returned what the caption says.

| Time | Shot | URL or action | Caption |
| --- | --- | --- | --- |
| 0:00 | Title card | none | "Praman Desk. Pre-payment verification for agents. 96c40c6, live on Vercel." |
| 0:08 | Live code-patch, commit reference | `https://praman-desk-live.vercel.app/api/miner/code-patch?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F96c40c60da4791b4157736258a6c812c17f4f9cc` | "The intent asks for a repository and commit. The route reads the real GitHub Actions check runs." |
| 0:28 | Same answer, fields highlighted | same page, highlight `conclusion`, `passed`, `commit`, `pipeline` | "conclusion success, passed true, commit 96c40c60da47, pipeline URL. The 256 byte request field means the input is a reference, never a diff." |
| 0:45 | Failure honesty | `...?patch=https%3A%2F%2Fgithub.com%2FVishAlgoDev%2Fpraman-desk%2Fcommit%2F0000000000000000000000000000000000000000` | "A commit that does not exist answers neutral with passed false and names HTTP 404. It never guesses a pass." |
| 1:00 | Threat IP | `https://praman-desk-live.vercel.app/api/miner/threat-ip?ip=45.33.32.156` | "EXPOSED, malicious false, four feeds named. Shodan saw exposed services, no feed called it malicious, and the answer says both." |
| 1:15 | Web search | `https://praman-desk-live.vercel.app/api/miner/web-search?query=telegraph%20protocol%20hackathon` | "Season II close date, four tracks, prize pool, from a live read." |
| 1:30 | Buyer ledger | `https://praman-desk-live.vercel.app/api/ledger` | "32 paid calls, $0.30 spent. This is our wallet paying other operators, not other operators paying us." |
| 1:48 | Paid MCP receipt | terminal: `npx @telegraphprotocol/telegraph-protocol-mcp@2.4.5` call for FX_NOW_EUR, then the receipt hash | "One call through the official client to miner 6597 at rate 0.94473. Receipt 0x531e8222, signal 0x0100d29a." |
| 2:05 | Miner page | `https://devnode.telegraphprotocol.com/api/miners/6314` | "Active, 94 intents, and four warnings shown on screen. Two are real defects and they are queued." |
| 2:20 | EvalPool validation | terminal: `node scripts/validate-evalpool-rows.mjs` | "16,871 rows, zero duplicates across six batches, truth equal to the chosen side on every row." |
| 2:35 | Test suite | terminal: `npm test` tail | "2277 manifest checks, 34 contract checks, exit 0." |
| 2:50 | Close | title card with repo and live URL | "Repo, runbook, facts file. Numbers a judge can re-run are marked; operator-held numbers are marked as such." |

Recording notes:

* Run `npm test` before recording so the tail in shot 11 is from the same commit as the URL bar.
* Shot 3 needs a 40 zero commit. It returns 404 fast and does not need a repo that exists.
* Do not cut away from the four answer fields in shot 2. They are the whole argument.
* Keep the four warnings visible for at least three seconds in shot 9. Cutting them makes the honesty
  claim in the close look staged.

## 5. Things to check before posting anything

1. `[SPACE_URL]`, `[ANJOMAN_APP_URL]` and `[DISCORD_HANDLE]` are filled in.
2. The `#266` comment goes on the issue, not on a PR, and the account posting it is the operator's.
3. The Discord message is posted as a new message and the Nov 22 post is edited to link to it, so the
   stale Part 1 claims stop circulating on their own.
4. If an older post names `0x497FF1bE8cc0C95A7a14165A4999768C47fc0109` or any other address, disclose
   it in the same breath as the two wallets above. One team, every address, no exceptions.
5. Nothing in this file has been posted. Posting is the operator's call.
