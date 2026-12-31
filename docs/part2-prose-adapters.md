# Part 2 prose-v2 evaluator adapters

Three fine-tuned MiniCheck deltas trained on natural prose (`eval-data/part2-prose/`, 720/240/240),
published as the GitHub Release [`part2-prose-v1`](https://github.com/VishAlgoDev/praman-desk/releases/tag/part2-prose-v1)
and served beside the seven v10 packages on the evaluator Space.

Trained from commit `104e40c`. Every package cleared `float_runtime.train_adapter`'s `gate_dataset()`
with `gate_ok=True`.

## Verified results

Sealed test is n=240 held out from the 720-row training split. OOD is 60 unseen pairs.
"Margin" is the gap between the winning and losing class score, so a larger margin means the
verdict is less sensitive to a small logit shift.

| Family | Sealed test (n=240) | OOD base → tuned | Margin | Size | SHA-256 | Keccak-256 |
|---|---:|---|---:|---:|---|---|
| `DOCUMENT_AUTHENTICITY` | `1.0000` | `0.500 → 0.600` (`+10.00 pp`) | `0.285 → 3.524` (`+1,135.25%`) | 3,162,936 B | `2f07b43004d7a1fd5439e9dc7a60c8410f6ec0271b9b7d73c1b7ce3d6375a452` | `0x70717b85a7770de752d55bbc3608bcda22173d2776099aab6bd9b4d4148dc094` |
| `SANCTIONS_SCREENING_MATCH` | `1.0000` | `0.367 → 0.400` (`+3.33 pp`) | `-0.437 → +0.046` (`+110.58%`) | 3,162,944 B | `d7dddc281a3ab8797fb376acb94269a2faf59cce724168e572d1241f6e3582eb` | `0xcd49768e68638ed300d2bf7bfa22e742a9f5b54d5fba52d69c6c27ac6b749d1e` |
| `CONTRACT_OBLIGATION_AUDIT` | `1.0000` | `0.717 → 0.700` (`-1.67 pp`) | `1.231 → 2.886` (`+134.52%`) | 3,162,944 B | `30e48466a75e422fae027d27fa350d5f6352f1120da61acb29c920e113e26418` | `0xc6ec33eb046d87addc24fcda3c3903f5e12b52c0d6a732b7d85d8d314794dab1` |
| `INVOICE_LEDGER_RECONCILE` — **not served** | `0.8917` | `0.733 → 0.600` (`-13.33 pp`) | `0.987 → 0.618` (`-37.39%`) | 3,162,944 B | `f25b2d6b8c407e741c267b8e3e9f95738dd0a9718df04d8459ff587e2a30a634` | `0xc27a98c9929baab63a70f37366e565bffada6af744074804ea2f935becb8c330` |

Two of the three served deltas move OOD accuracy slightly the wrong way (`CONTRACT_OBLIGATION_AUDIT`
`-1.67 pp`) while widening the margin; the release keeps them because the margin gain is what the
sealed-test verdict depends on. `INVOICE_LEDGER_RECONCILE` is excluded: its unseen OOD accuracy fell
13.33 percentage points and its sealed test fell to `0.8917`, so registering it would be a
regression the table could not hide.

## Routes

The Space (`scripts/hf_space_v10_app.py`) serves these beside the v10 routes. The seven v10
packages keep their filenames, hashes, ports (`18100 + index`) and URLs; the prose deltas get their
own intent keys and their own ports so neither family can shadow the other.

| Intent key (route) | Port | Package |
|---|---:|---|
| `DOCUMENT_AUTHENTICITY_PROSE_V2` | 18200 | `DOCUMENT_AUTHENTICITY_PROSE_V2.safetensors` |
| `SANCTIONS_SCREENING_MATCH_PROSE_V2` | 18201 | `SANCTIONS_SCREENING_MATCH_PROSE_V2.safetensors` |
| `CONTRACT_OBLIGATION_AUDIT_PROSE_V2` | 18202 | `CONTRACT_OBLIGATION_AUDIT_PROSE_V2.safetensors` |

Each answers on `POST /{intent}` and `POST /{intent}/runnable`, through the same `LazyTokenizer`
and the same liveness/one-retry path as the v10 intents. `/health` reports them under
`prose_v2_warm_intents` and any download failure under `prose_v2_errors`; `warm_intents` keeps its
previous meaning (the v10 packages) so existing callers are unaffected.

## Deployment status: the release has no assets

As of 2026-12-22 the tag `part2-prose-v1` exists with this table in its notes, but its asset list is
empty: every download URL above answers `HTTP 404`. The routes are wired and will serve the moment
the four files are uploaded to the release, and until then each prose-v2 intent answers `503` with
the reason in `prose_v2_errors`. Check the current state with:

```bash
python3 scripts/test_prose_v2_routes.py
```

That check asserts the route contract (the seven v10 keys, filenames, hashes and ports unchanged,
the three prose-v2 keys and URLs exact, the excluded delta absent) and prints a `WARN` line for each
asset it cannot download, so a green run never implies the weights are reachable.

## Verifying a package by hand

```bash
curl -L -o DOCUMENT_AUTHENTICITY.safetensors \
  https://github.com/VishAlgoDev/praman-desk/releases/download/part2-prose-v1/DOCUMENT_AUTHENTICITY.safetensors
sha256sum DOCUMENT_AUTHENTICITY.safetensors
python3 -c "from Crypto.Hash import keccak; h=keccak.new(digest_bits=256); h.update(open('DOCUMENT_AUTHENTICITY.safetensors','rb').read()); print('0x'+h.hexdigest())"
```

Compare against the table above. A mismatch means the file is not the artifact these numbers
describe, whatever its name.

## Not to be added without a re-measurement

`INVOICE_LEDGER_RECONCILE_PROSE_V2` must not be registered, and must not be reintroduced under
another name, unless a fresh OOD run shows the regression closed. The number is in the table so the
decision can be re-derived rather than remembered.
