# Part 2 evaluator adapters

Status: datasets, audit, trainer, metrics gate, keepalive and the serving fix are in
this branch. **No weights, no metrics and no registration receipt exist yet** — they
need a GPU and an HF token, which this environment does not have. Nothing below
claims a number that was not measured.

## Why Part 1 did not land

Four separate causes, all reproduced on 2026-12-18 against the live Space.

**1. The executor scores tokens, not text.** `POST /{intent}` accepts
`{"batch": [...]}` and requires each item to carry `tokens`:

```
POST /PURCHASE_ORDER_VERIFY  {"batch":[{"prompt":"PO-4471 ..."}]}
  -> {"results":[{"error":"wasm/runtime: score called with no tokens — the text was not tokenised"}]}

POST /PURCHASE_ORDER_VERIFY  {"batch":[{"tokens":[1,15511,271,...]}]}
  -> {"results":[{"score":1065658446}]}   # float32 1.0364
```

Any caller that sends prose — including a grader — gets a scoring failure, not a
verdict. This is the single most likely cause of the "returned 500" reports.

**2. The adapter itself works.** Given tokens it separates a correct purchase order
from a broken one cleanly:

| input | score |
|---|---|
| PO with subtotal, tax, freight and total all consistent | 0.9086 |
| same PO with tax 425.00 where 8% of 2500.00 is 200.00 | 0.0008 |

So the Part 1 adapter is not garbage; it was unfed.

**3. `val_accuracy: 1` was a split artifact.** In `eval-data/v8_*.jsonl` every
training prompt carries an id like `PO-TR-1000` and every validation prompt
`PO-VA-1000`. The split is written into the input, so a model can read the marker
instead of doing arithmetic. `scripts/check-evaluator-leakage.mjs` now rejects that
shape, and its self-test asserts the rejection.

**4. Cold start.** `/health` answers 503 while the Space boots. Observed today:
`/health 200` in 168–215 ms when warm. A grader hitting a sleeping Space sees a
failure indistinguishable from a broken adapter.

`awaiting_seed_epoch` is platform-side queue state after `registerWasm`; nothing in
this repository can advance it. Part 1 also registered `.safetensors` through
`registerWasm`, which is the wasm family — Part 2 accepts safetensors LoRA deltas
for judgment and hybrid intents only, so the Part 1 registrations are the wrong
family regardless of accuracy.

## What is in this branch

| file | role |
|---|---|
| `scripts/build-evaluator-datasets-part2.mjs` | generates train/val/test for the five intents |
| `scripts/lib/part2-pools.mjs` | entity pools |
| `scripts/check-evaluator-leakage.mjs` | leakage audit, fails the build on the Part 1 defect |
| `scripts/test-evaluator-datasets.mjs` | determinism, manifest consistency, and a proof the audit rejects a leaky fixture |
| `scripts/train-evaluator-lora.py` | trainer, prepared and not run (needs GPU) |
| `scripts/score-evaluator-lora.py` | scores val, the sealed test split and each label with the trained adapter |
| `scripts/deploy-hf-space-bridge.py` | uploads the two bridge files to the Space, never the weights |
| `notebooks/train_part2_lora.ipynb` | Colab/Kaggle run: train, score, gate, optional upload and deploy |
| `scripts/check-adapter-metrics.mjs` | refuses unevidenced or fabricated metrics |
| `scripts/keepalive-hf-space.mjs` | wakes the Space, warms intents, records what it saw |
| `scripts/test-keepalive-probe.mjs` | unit checks that a 200 with a runtime error is not readiness |
| `scripts/lib/hf_batch_tokenize.py` | text → tokens bridge used by the Space app |
| `.github/workflows/hf-space-keepalive.yml` | keepalive every 30 minutes |

## Datasets

Five intents, 240 train / 80 val / 80 sealed test each, 400 scenario families, seed
`20261218`. Deterministic: regenerating reproduces the files byte for byte.

```
PURCHASE_ORDER_VERIFY_GENERAL      VERIFIED 172 / DISCREPANCY_DETECTED 228
INVOICE_LEDGER_RECONCILE_GENERAL   RECONCILED 115 / DISCREPANCY_DETECTED 285
CONTRACT_OBLIGATION_AUDIT_GENERAL  COMPLIANT 160 / BREACH 80 / INSUFFICIENT_EVIDENCE 160
DOCUMENT_AUTHENTICITY_GENERAL      AUTHENTIC 160 / TAMPERED 80 / INCONCLUSIVE 160
SANCTIONS_SCREENING_MATCH_GENERAL  NO_MATCH 200 / MATCH 134 / REVIEW_REQUIRED 66
```

Design rules, each enforced by the audit:

- **No split markers.** Ids are hex digests of content, uniform across splits.
- **Family-level split.** A scenario and its phrasing land in exactly one split.
- **Phrasing is independent of the label.** Phrasing is chosen by hash, not by kind;
  an early draft had five kinds and five phrasings advancing in step, which the
  audit caught as a style leak.
- **Entities are not label-confined.** Vendors appear in both clean and listed
  sanctions cases.
- **Hard negatives** are 33–75% of the held-out splits: tax that ignores the stated
  rate, a quantity and price that compensate to the same total, a vendor that differs
  from the purchase order, a name that overlaps a listed entity without matching it,
  an email claiming performance with no evidence attached.
- **Document evidence is symmetric.** Authentic and tampered cases use identical
  wording and differ only in the digest values and the order of two timestamps, so
  the verdict needs a comparison rather than a keyword.
- **Sanctions prompts carry the evidence.** Each prompt names the query entity and
  one snapshot entry with list, program, country and registration, so the verdict is
  derivable from the text: matching name and registration is a match, a shared token
  with a different legal form and registration is not, and an identical name with a
  conflicting registration needs review.
- **Preference pairs are symmetric.** `chosen` and `rejected` share one evidence
  sentence and differ only in a final verdict clause; both use verdicts from that
  intent's own label set, and no answer carries a meta token such as "Incorrect".
  Every row declares `label_kind: "preference_pair"`.

Audit result: 106/106 checks pass, including four negative controls that the audit
must reject: a rejected answer that says "Incorrect:", a rejected verdict borrowed
from another intent, a pair whose key sets differ, and a pair whose evidence body
differs. Bag-of-words probe on the prompt alone, against the
majority baseline:

| intent | probe | majority |
|---|---|---|
| PURCHASE_ORDER_VERIFY_GENERAL | 53.8% | 57.5% |
| INVOICE_LEDGER_RECONCILE_GENERAL | 71.3% | 72.5% |
| CONTRACT_OBLIGATION_AUDIT_GENERAL | 66.3% | 50.0% |
| DOCUMENT_AUTHENTICITY_GENERAL | 50.0% | 50.0% |
| SANCTIONS_SCREENING_MATCH_GENERAL | 70.0% | 51.2% |

Document authenticity is exactly at chance: the words do not carry the answer, the
digests do. Purchase order is below the majority baseline. The two intents with real
signal (contract clause language, sanctions list vocabulary) are semantic rather than
structural — a model should use those words.

## Training

Prepared, not executed. `scripts/train-evaluator-lora.py`:

- base model `MiniCheck-DeBERTa-v3-large-512`, foundation `ec915083…`
- LoRA r=8, alpha=32, dropout 0.05, target `query_proj/key_proj/value_proj/dense`
- 3 epochs, lr 1.5e-4, max length 512, batch 4 × grad-accum 4, seed 20261218
- export `{INTENT}.safetensors` as a LoRA delta, then score val and the sealed test

```
python scripts/train-evaluator-lora.py --intent PURCHASE_ORDER_VERIFY_GENERAL \
    --data-dir eval-data/part2 --out-dir runs/part2
node scripts/check-adapter-metrics.mjs runs/part2/PURCHASE_ORDER_VERIFY_GENERAL/metrics.json
```

`check-adapter-metrics.mjs` recomputes the dataset digest from the files on disk,
requires a sealed-test accuracy, requires trainable parameters to be a plausible
fraction of the base model, and refuses a perfect score that is not backed by a
per-label breakdown on at least 200 held-out rows. Honest metrics pass 31/31; a
fabricated file with a wrong digest and a perfect score fails.

Three things had to be fixed before a GPU run would produce a sealed-test number at
all. The trainer skips every row that lacks a separate reference answer unless
`--allow-no-reference` is passed, and our rows carry `chosen`/`rejected` only. Without
`--test-data` its gate runs on validation, so the score is not held out. And it writes
`result.json`, not the `metrics.json` the wrapper was reading. The wrapper now passes
both flags, reads `result.json`, and calls the scorer for validation, sealed-test and
per-label accuracy; when no test score is produced it exits 2 and prints the exact
command to run instead of writing an incomplete metrics file.

The datasets are hashed byte for byte, so `.gitattributes` pins `eval-data/**/*.jsonl`
and the manifest to LF: a Windows checkout with `core.autocrlf=true` would otherwise
rewrite them to CRLF and every digest would stop matching.

## Serving requirements

1. `POST /{INTENT}` with `{"batch":[{"prompt":"..."}]}` — the Space tokenizes and
   forwards `{"tokens":[...]}`. Adapter keys drop the `_GENERAL` suffix. The
   tokenizer loads lazily: a request that arrives before `tokenizer.json` is on disk
   does not cache the miss, so the Space recovers once the download finishes.
2. A 200 is not readiness. The executor answers 200 with a per-item error inside
   `results[0].error`; the keepalive counts an intent ready only when `results` is
   non-empty and `results[0].score` is numeric.
3. `/health` must be 200 and `stage` `ready` before a grader calls an intent.
4. Keep the Space warm: the scheduled workflow pings every 30 minutes. Free Spaces
   sleep after inactivity; a cold start costs 20–60 s and answers 503 meanwhile.
5. Pin `tokenizers<1` in the Space requirements: 1.0.0 removed `Tokenizer.encode`,
   which the bridge needs.
6. Timeouts: the executor answers in under 300 ms when warm; allow 180 s for a cold
   first call.

## What is missing

- **A GPU** to run the trainer, and a run per intent (5 runs).
- **An HF token** to push `{INTENT}.safetensors` and redeploy the Space with the
  tokenize bridge and the `tokenizers<1` pin.
- **Real held-out metrics.** Until the trainer runs, no accuracy figure exists for
  these datasets, and none is quoted here.
- **Registration.** No on-chain registration is performed in this branch and no gas
  is spent.

## Out-of-distribution set and the base-versus-tuned A/B

The in-distribution sets are templated, so a held-out score on them measures template
recall as much as judgment. `eval-data/part2-ood/` holds 60 hand-written pairs per
intent whose prompts share no five-word run with the 1,200 templated prompts per intent;
`scripts/check-ood-datasets.mjs` measures that overlap and flags a copied prompt as a
control, so the check can fail.

`scripts/score-evaluator-lora.py --ab-base` scores the same OOD pairs twice — the
foundation as shipped, and the foundation with the delta — and reports accuracy, mean
margin (`reward(chosen) - reward(rejected)`), the margin delta and the percent expansion.
Expansion is relative to the absolute base margin, so a negative base margin still gives
a readable sign.

One caveat is enforced rather than documented: if the foundation checkpoint ships no
two-class head, transformers initialises one at random and a base margin would be noise.
`classifier_head_shipped()` detects that and the A/B reports `margin_expansion_pct: null`
instead of quoting a number against an untrained head.

## Blind grading before registering a one-intent manifest

`scripts/blind-grade-specialists.mjs` sends 16 cases per deterministic intent whose
correct answer is fixed by arithmetic or by a public sanctions entry, and grades the
verdict and the key number. `scripts/serve-local-api.mjs` runs the same handleApiRequest
the deployment runs, so a fix can be measured on a branch instead of waiting for a
deploy. Local and live scores agreed exactly before the fixes, which is what makes the
local after-numbers trustworthy.

| intent | before | after | what was wrong |
| --- | --- | --- | --- |
| `PURCHASE_ORDER_VERIFY_GENERAL` | 16/16 | 16/16 | — |
| `SANCTIONS_SCREENING_MATCH_GENERAL` | 16/16 | 16/16 | — |
| `CONTRACT_OBLIGATION_AUDIT_GENERAL` | 15/16 | 15/16 | MSMED pay-when-paid at 90 days returns Unclear |
| `INVOICE_LEDGER_RECONCILE_GENERAL` | 12/16 | 16/16 | ledger total took the last entry instead of summing |
| `DOCUMENT_AUTHENTICITY_GENERAL` | 11/16 | 16/16 | a stated digest mismatch was not classified |

Two defects, both fixed in this branch:

- **Invoice**: `resolvedLedTotal` used `ledAmounts[ledAmounts.length - 1]`, so
  `"600.00 and 400.00"` was read as 400.00 and a reconciling invoice reported a
  discrepancy. `sumLedgerAmounts` now sums entries, subtracts credit-note wording
  per entry, and lets an explicitly labelled total win so itemisation is not
  double-counted. Single-entry reconciliation is unchanged.
- **Document**: `src/intelligence/document-evidence.mjs` scored sentences, but had no
  digest rule. A prompt saying "digest does not match ... signature verifies" scored
  Authentic from the single signature pass. Digest and checksum outcomes are now
  classified in both directions, the signature-failure pattern accepts "signature
  verification fails", and Authentic requires two corroborating signals instead of one —
  the bar the endpoint already documented. The one intact false negative was a pattern
  gap ("digest match", "chains to the authority", "no revocation" were unrecognised),
  not a reason to weaken the bar: those three phrases now count, and a lone passing
  check still returns Inconclusive.

`manifests/isolated/` carries the five one-intent manifests, validated structurally by
`scripts/validate-manifests.mjs` (size, single intent, single route, auth none, live
base_url) and none registered on-chain.

## Additional intents measured

`scripts/blind-grade-extras.mjs` grades four more live intents the same way. Two of them
were failing for verdict defects that are now fixed:

| intent | before | after | what was wrong |
| --- | --- | --- | --- |
| `SLA_COMPLIANCE_GENERAL` | 4/8 | 8/8 | only bound an observed duration after the literal word "actual" |
| `SSL_VERIFICATION_CERT` | 4/4 on text | 6/6 | `verdict` was the constant "ok" for a valid and an expired certificate alike |
| `CVE_LOOKUP_CVSS` | 6/6 | 6/6 | — |
| `CORPORATE_REGISTRY_LOOKUP_GENERAL` | 4/4 | 4/4 | — |

`sendJson` derives `verdict` from `status`, and the ssl-verify route set `status: "ok"`
whenever the inspection completed — which is also true of an expired certificate. The
certificate's own condition now has its own field: `VALID`, `EXPIRED`, `SELF_SIGNED`,
`INVALID` (untrusted chain, wrong host, not yet valid) or `ERROR` (no connection).
`certificate_valid` and `status` are unchanged, so existing callers keep working.

Two classifications were wrong on the first attempt and are covered by tests now:
`SELF_SIGNED_CERT_IN_CHAIN` is an untrusted root, not a self-signed leaf, so it is
`INVALID`; and a not-yet-valid certificate is `INVALID`, not `EXPIRED`.

`SLA_COMPLIANCE_GENERAL` required "actual" before it would read an observed duration, so
"the first reply came after 5 hours" abstained. The observed-duration pattern now accepts
narrative forms — came/met/landed/arrived/answered/handled/addressed/finished/completed/
closed/fixed/delivered — while still abstaining when one side of the comparison is missing.

`manifests/isolated/` now carries nine one-intent manifests, one per graded intent.
`praman-sanctions-screen.yaml` marks both `name` and `question` optional, matching the
others: a prose-only caller passing just `question` is answered, so requiring `name`
rejected a shape the route handles.

## Cold boot on the tokenize bridge

`scripts/hf_space_v10_app.py` had two cold-start paths that could surface as a 500 with an
`httpx` traceback on the first request after a deploy:

- the proxy reused a cached port without checking the process was alive, so a restarted
  runner left a stale port that refused connections;
- a transport error escaped the handler instead of becoming a retryable answer.

It also treated any answer from the readiness probe as "warm", including a 5xx from a
runner that had bound its port but was still loading. The proxy now always runs the
liveness check, the readiness probe requires a non-5xx answer, and a transport error is
re-pointed at a fresh runner once and then reported as 503 with `Retry-After`, which is
what the keepalive probe already knows how to retry.
