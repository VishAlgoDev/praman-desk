# Upstream PR states — verified 2026-12-18

Step 7 of `.agents_tmp/PLAN.md`. Every upstream pull request opened from this
repository into `telegraphprotocol/bounties` was re-queried through the GitHub
API on 2026-12-18. Result: **all six are closed and none was merged.**

| PR | Title | State | `merged_at` |
|---|---|---|---|
| [#217](https://github.com/telegraphprotocol/bounties/pull/217) | Mission 04 legal evaluator adapter | closed | null |
| [#218](https://github.com/telegraphprotocol/bounties/pull/218) | evaluator adapter | closed | null |
| [#219](https://github.com/telegraphprotocol/bounties/pull/219) | evaluator adapter | closed | null |
| [#220](https://github.com/telegraphprotocol/bounties/pull/220) | evaluator adapter | closed | null |
| [#221](https://github.com/telegraphprotocol/bounties/pull/221) | evaluator adapter | closed | null |
| [#222](https://github.com/telegraphprotocol/bounties/pull/222) | deterministic GRID_POWER_PRICE adapter | closed | null |

Command used:

```
GET /search/issues?q=author:VishAlgoDev+type:pr+org:telegraphprotocol
GET /repos/telegraphprotocol/bounties/pulls/{217..222}
```

## What this means

Track 3 credit cannot rest on these PRs. The contribution that does stand is
the evaluation material itself, submitted through the pool and attested on the
devnode — the PRs were an attempt to land adapters upstream, and they were
closed without merge.

No current public document in this repository presents them as merged:
`README.md`, `JUDGE.md` and `SUBMISSION_DOSSIER.md` do not cite them. The
remaining mentions are in unsent drafts under `docs/drafts/`, one showcase draft
(now annotated with the closed state), and `.agents/skills/`, which already
describes #217–#222 as a merge trap rather than as credit.

## Rule for future claims

A PR may be described as opened, closed or merged, always with the date and the
`merged_at` value. "Contributed upstream" without a merged state is not a claim
this repository should make.
