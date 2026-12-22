#!/usr/bin/env python3
"""Score a trained Part 2 evaluator adapter on validation and the sealed test split.

Why this exists: float_runtime.train_adapter reports a single gate score for whichever
split it gated on. When the wrapper does not pass --test-data, that split is the
validation set, so a run produces no sealed-test number at all — and the metrics gate
rejects a file without one. This step loads the trained adapter and scores val, the
sealed test split, and each row label, so the numbers in metrics.json are measured.

It reuses the foundation's own loader and evaluator (float_runtime.train_adapter
build_model / evaluate) rather than reimplementing the reward head, so the score is
computed exactly as training computed it.

Usage:
  python scripts/score-evaluator-lora.py \
      --intent PURCHASE_ORDER_VERIFY_GENERAL \
      --adapter runs/part2/PURCHASE_ORDER_VERIFY_GENERAL/run/adapter \
      --baseline /content/baseline \
      --data-dir eval-data/part2 \
      --out runs/part2/PURCHASE_ORDER_VERIFY_GENERAL/scores.json

Prints the scores as JSON. Exits 2 with instructions when the runtime cannot be
imported or the adapter cannot be loaded, rather than reporting a number it did not
compute.
"""
import argparse
import json
import sys
from pathlib import Path

INTENTS = [
    "PURCHASE_ORDER_VERIFY_GENERAL",
    "INVOICE_LEDGER_RECONCILE_GENERAL",
    "CONTRACT_OBLIGATION_AUDIT_GENERAL",
    "DOCUMENT_AUTHENTICITY_GENERAL",
    "SANCTIONS_SCREENING_MATCH_GENERAL",
]


def resolve_base_model(requested, baseline, runtime_default=None):
    """Where the foundation weights live.

    A relative --base-model is resolved against --baseline, not the working directory: the trainer
    passes `foundation/training-base` and runs with cwd set to the baseline checkout, so resolving
    against cwd here would silently score a different model than the one that was trained.
    """
    if requested:
        p = Path(requested)
        return p if p.is_absolute() else Path(baseline) / p
    if runtime_default:
        return Path(runtime_default)
    training_base = Path(baseline) / "foundation" / "training-base"
    return training_base if training_base.is_dir() else Path(baseline) / "foundation"


def run_with_clean_stdout(work):
    """Run `work` with stdout pointed at stderr, so only the caller's JSON reaches stdout.

    transformers and torch print to stdout on import and on load; a scorer whose stdout is parsed
    as JSON has to keep that channel clean.
    """
    real = sys.stdout
    sys.stdout = sys.stderr
    try:
        return work()
    finally:
        sys.stdout = real


def read_rows(path):
    """Rows with their label, in file order. The trainer's loader drops the label, so
    per-label accuracy needs this alongside the pairs it returns."""
    rows = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    return rows


def summarize(labels, diffs):
    """Accuracy and per-label accuracy from reward differences.

    `diffs[i]` is reward(chosen) - reward(rejected) for the pair at index i; a positive
    value means the model preferred the chosen answer. Pure arithmetic, so it is
    tested without a GPU.
    """
    if not diffs:
        return {"accuracy": None, "n": 0, "per_label_accuracy": {}}
    wins = sum(1 for d in diffs if d > 0)
    by_label = {}
    for label, d in zip(labels, diffs):
        bucket = by_label.setdefault(label, [0, 0])
        bucket[1] += 1
        if d > 0:
            bucket[0] += 1
    return {
        "accuracy": round(wins / len(diffs), 4),
        "n": len(diffs),
        "per_label_accuracy": {k: round(w / n, 4) for k, (w, n) in sorted(by_label.items()) if n},
    }


def margin_stats(diffs):
    """Mean decision margin and accuracy from reward differences.

    The margin is mean(reward(chosen) - reward(rejected)): how far the model separates
    the two answers, not just how often it picks the right one. A model can be accurate
    with a thin margin, which is what an OOD probe punishes first.
    """
    if not diffs:
        return {"n": 0, "mean_margin": None, "accuracy": None}
    wins = sum(1 for d in diffs if d > 0)
    return {
        "n": len(diffs),
        "mean_margin": round(sum(diffs) / len(diffs), 6),
        "accuracy": round(wins / len(diffs), 4),
    }


def margin_expansion(base_mean, tuned_mean):
    """Percent change in mean margin from base to tuned, or None when undefined.

    Relative to |base| so a negative base margin (the base preferring the wrong answer)
    still gives a readable sign: positive means the tuned model separates the pair more.
    """
    if base_mean is None or tuned_mean is None:
        return None
    if abs(base_mean) < 1e-9:
        return None
    return round(100.0 * (tuned_mean - base_mean) / abs(base_mean), 2)


def is_lora_param(name):
    """LoRA matrices are the only parameters the delta trains besides the reward head."""
    return "lora_" in name.lower()


def count_params(named_numels, head_numels):
    """(trainable, total) for the metrics gate.

    The adapter is loaded frozen, so every parameter has requires_grad False and
    counting by that flag reports zero — which the gate rejects. Trainable is therefore
    counted by name: the LoRA matrices plus the reward head that the trainer saves
    beside them.
    """
    total = sum(n for _, n in named_numels)
    lora = sum(n for name, n in named_numels if is_lora_param(name))
    return lora + sum(head_numels), total


def pair_diffs(model, tok, runtime, pairs, hp):
    """reward(chosen) - reward(rejected) for every pair, in file order."""
    import torch
    from torch.utils.data import DataLoader

    device = next(model.parameters()).device
    model.eval()
    diffs = []
    loader = DataLoader(pairs, batch_size=hp.eval_batch, shuffle=False,
                        collate_fn=runtime.PairCollator(tok, hp.max_length))
    with torch.no_grad():
        for batch in loader:
            rc = runtime._reward(model, batch["chosen_input_ids"].to(device), batch["chosen_attention_mask"].to(device))
            rr = runtime._reward(model, batch["rejected_input_ids"].to(device), batch["rejected_attention_mask"].to(device))
            diffs += (rc - rr).float().cpu().tolist()
    return diffs


def score_split(model, tok, runtime, rows, path, hp):
    """Evaluate one split and return accuracy, per-label accuracy and the diffs."""
    import torch

    pairs = runtime.read_pairs_jsonl(path, allow_no_reference=True)
    if not pairs:
        return {"accuracy": None, "n": 0, "per_label_accuracy": {}, "pairs": 0, "rows": len(rows)}
    if len(pairs) != len(rows):
        raise SystemExit(
            f"{path}: the trainer loaded {len(pairs)} pairs but the file has {len(rows)} rows; "
            "labels cannot be aligned, so no per-label score is reported"
        )
    report = runtime.evaluate(model, tok, pairs, hp)
    diffs = pair_diffs(model, tok, runtime, pairs, hp)
    labels = [r.get("label") or r.get("match_label") or "UNLABELED" for r in rows]
    summary = summarize(labels, diffs)
    summary["gate"] = {k: report.get(k) for k in ("pairwise_accuracy", "length_baseline", "beats_length_baseline", "verdict", "fail_reason")}
    summary["pairs"] = len(pairs)
    summary["rows"] = len(rows)
    return summary


REWARD_HEAD_NAMES = ("classifier", "score")


def is_reward_head_name(name):
    """True for the two-class head under its plain and its peft-wrapped name.

    peft keeps a `modules_to_save` module at `<head>.modules_to_save.default`, so a test
    that only knows `classifier` / `score` finds no head once the adapter is attached and
    the run dies with "no two-class classifier head found in the loaded model".
    """
    plain = REWARD_HEAD_NAMES
    wrapped = tuple(f"{n}.modules_to_save.default" for n in plain)
    return name.endswith(plain + wrapped)


def is_reward_head_key(key):
    """True when a checkpoint tensor key belongs to the two-class head."""
    return "." in key and is_reward_head_name(key.rsplit(".", 1)[0])


def classifier_head_shipped(base_dir):
    """True when the foundation checkpoint ships a two-class head.

    If it does not, transformers initialises one randomly, the base model separates
    nothing, and a base-versus-tuned margin would be a comparison against noise rather
    than against the foundation's own scorer. The A/B refuses to claim expansion in
    that case.
    """
    base = Path(base_dir)
    keys = []
    index = base / "model.safetensors.index.json"
    try:
        if index.exists():
            keys = list(json.loads(index.read_text())["weight_map"].keys())
        else:
            for candidate in sorted(base.glob("*.safetensors")):
                from safetensors import safe_open

                with safe_open(str(candidate), framework="pt") as f:
                    keys += list(f.keys())
    except Exception:
        return None
    return any(is_reward_head_key(k) for k in keys)


def select_device(torch):
    """Score on the GPU when there is one.

    build_model leaves the model on CPU, and scoring a DeBERTa-v3-Large on CPU took over six
    minutes per intent at 0% GPU utilisation. torch is passed in rather than imported so this
    stays testable where torch is not installed.
    """
    try:
        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        return "cpu"


def load_model(runtime, base_model, adapter_dir, hp):
    """Build the foundation model, attach the trained LoRA, restore the reward head.

    With adapter_dir None the foundation is returned untouched, which is the base side
    of the A/B. Both sides are moved to the scoring device, so the A/B compares the same
    hardware and neither side silently runs on CPU.
    """
    import torch

    device = select_device(torch)
    model, tok = runtime.build_model(str(base_model), hp)
    if adapter_dir is None:
        model.eval()
        return model.to(device), tok, []
    adapter_dir = Path(adapter_dir)
    # build_model already wrapped the base in a PeftModel, so load the trained weights
    # into that adapter in place. PeftModel.from_pretrained would wrap it a second time
    # and count the base model twice.
    try:
        if hasattr(model, "load_adapter"):
            model.load_adapter(str(adapter_dir), adapter_name="default", is_trainable=False)
        else:
            from peft import PeftModel

            model = PeftModel.from_pretrained(model, str(adapter_dir), is_trainable=False)
    except Exception as exc:
        raise SystemExit(
            f"could not load the LoRA adapter from {adapter_dir}: {exc}\n"
            "Pass --adapter <run>/adapter (the PEFT directory), not the .safetensors delta."
        )
    head_path = adapter_dir / "reward_head.pt"
    if not head_path.exists():
        raise SystemExit(
            f"{head_path} is missing. The reward head is trained in full and is not part of "
            "the LoRA delta; re-run training so float_runtime writes it next to the adapter."
        )
    state = torch.load(str(head_path), map_location="cpu")
    head = None
    for name, module in model.named_modules():
        if isinstance(module, torch.nn.Linear) and module.out_features == 2 and is_reward_head_name(name):
            head = module
    if head is None:
        raise SystemExit("no two-class classifier head found in the loaded model")
    with torch.no_grad():
        head.weight.copy_(state["weight"].to(head.weight.dtype))
        if "bias" in state and head.bias is not None:
            head.bias.copy_(state["bias"].to(head.bias.dtype))
    model.eval()
    # Moved after the head restore so the checkpoint tensors never have to be staged on the
    # GPU; Module.to mutates in place, so the head reference stays valid.
    model = model.to(device)
    head_numels = [v.numel() for v in state.values()]
    return model, tok, head_numels


def run_ab(model_base, model_tuned, tok, runtime, rows, path, hp):
    """Score the same pairs with the foundation and with the tuned adapter.

    Reports accuracy and mean margin for each side, the accuracy delta, the margin delta
    and the percent expansion. Margins are on the reward scale, so the two sides are
    comparable only because both are the same architecture with the same head shape.
    """
    pairs = runtime.read_pairs_jsonl(path, allow_no_reference=True)
    if not pairs:
        raise SystemExit(f"{path}: no pairs loaded")
    if len(pairs) != len(rows):
        raise SystemExit(f"{path}: {len(pairs)} pairs vs {len(rows)} rows; cannot align labels")
    labels = [r.get("label") or "UNLABELED" for r in rows]
    base_diffs = pair_diffs(model_base, tok, runtime, pairs, hp)
    tuned_diffs = pair_diffs(model_tuned, tok, runtime, pairs, hp)
    base = margin_stats(base_diffs)
    tuned = margin_stats(tuned_diffs)
    base.update(summarize(labels, base_diffs))
    tuned.update(summarize(labels, tuned_diffs))
    return {
        "pairs": len(pairs),
        "base": base,
        "tuned": tuned,
        "accuracy_delta": (None if base["accuracy"] is None or tuned["accuracy"] is None
                           else round(tuned["accuracy"] - base["accuracy"], 4)),
        "margin_delta": (None if base["mean_margin"] is None or tuned["mean_margin"] is None
                         else round(tuned["mean_margin"] - base["mean_margin"], 6)),
        "margin_expansion_pct": margin_expansion(base["mean_margin"], tuned["mean_margin"]),
    }


def parse_args(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--intent", required=True, choices=INTENTS)
    ap.add_argument("--adapter", default=None, help="PEFT adapter directory written by the trainer")
    ap.add_argument("--ab-base", action="store_true",
                    help="score the OOD pairs with the foundation and with the adapter, reporting margin expansion")
    ap.add_argument("--ood-dir", default="eval-data/part2-ood",
                    help="hand-written out-of-distribution pairs used by --ab-base")
    ap.add_argument("--baseline", default="/content/baseline", help="telegraph-wasm-baseline checkout")
    ap.add_argument("--base-model", default=None,
                    help="foundation weights directory; a relative path resolves against --baseline "
                         "(default: <baseline>/foundation/training-base, the weights the trainer starts from)")
    ap.add_argument("--data-dir", default="eval-data/part2")
    ap.add_argument("--out", default=None, help="write the scores JSON here as well as stdout")
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--lora-rank", type=int, default=8)
    ap.add_argument("--lora-alpha", type=int, default=32)
    return ap.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    text = run_with_clean_stdout(lambda: _score(args))
    if text is not None:
        print(text)


def _score(args):
    baseline = Path(args.baseline).resolve()
    if not (baseline / "float_runtime" / "train_adapter.py").exists():
        raise SystemExit(
            f"{baseline}/float_runtime/train_adapter.py not found.\n"
            "Clone the foundation runtime first:\n"
            "  git clone --depth 1 https://github.com/telegraphprotocol/telegraph-wasm-baseline.git baseline"
        )
    sys.path.insert(0, str(baseline))
    try:
        import float_runtime.train_adapter as runtime
    except Exception as exc:
        raise SystemExit(
            f"could not import float_runtime.train_adapter: {exc}\n"
            "Install the runtime dependencies first:\n"
            "  pip install -q 'transformers>=4.48,<5' 'peft==0.14.0' accelerate datasets safetensors torch"
        )

    hp = runtime.Hyperparams()
    hp.max_length = args.max_length
    hp.lora_rank = args.lora_rank
    hp.lora_alpha = args.lora_alpha

    base_model = resolve_base_model(args.base_model, baseline, getattr(runtime, "TRAINING_BASE_DIR", None))
    if not base_model.is_dir():
        raise SystemExit(
            f"base model directory not found: {base_model}\n"
            "  pass --base-model foundation/training-base (relative paths resolve against --baseline), "
            "or fetch the weights with the baseline's download-foundation.sh --training-base")

    if args.ab_base:
        if not args.adapter:
            raise SystemExit("--ab-base needs --adapter: it compares the foundation against the tuned delta")
        ood_path = Path(args.ood_dir) / f"{args.intent}.jsonl"
        if not ood_path.exists():
            raise SystemExit(
                f"{ood_path} not found. Build it first:\n  python scripts/build-ood-pairs.py")
        rows = read_rows(ood_path)
        shipped = classifier_head_shipped(base_model)
        model_base, tok, _ = load_model(runtime, base_model, None, hp)
        model_tuned, _, _ = load_model(runtime, base_model, args.adapter, hp)
        ab = run_ab(model_base, model_tuned, tok, runtime, rows, ood_path, hp)
        out = {
            "intent": args.intent,
            "split": "ood",
            "adapter": str(Path(args.adapter).resolve()),
            "base_head": ("checkpoint" if shipped else
                          "randomly-initialised" if shipped is False else "unknown"),
            **ab,
        }
        if shipped is False:
            out["margin_expansion_pct"] = None
            out["margin_delta"] = None
            print(
                "NOTE: the foundation checkpoint ships no two-class head, so transformers\n"
                "initialised one at random. Accuracy and margins below are still measured,\n"
                "but the margin expansion against that head would be a comparison with\n"
                "noise, so it is reported as null rather than quoted.", file=sys.stderr)
        text = json.dumps(out, indent=2)
        if args.out:
            Path(args.out).write_text(text + "\n")
        return text

    if not args.adapter:
        raise SystemExit("--adapter is required unless --ab-base is set")

    model, tok, head_numels = load_model(runtime, base_model, args.adapter, hp)

    data = Path(args.data_dir) / args.intent
    out = {"intent": args.intent, "adapter": str(Path(args.adapter).resolve())}
    for split in ("val", "test"):
        path = data / f"{split}.jsonl"
        rows = read_rows(path)
        result = score_split(model, tok, runtime, rows, path, hp)
        out[f"{split}_accuracy"] = result["accuracy"]
        out[f"{split}_rows"] = result["rows"]
        out[f"{split}_pairs"] = result["pairs"]
        out[f"{split}_per_label_accuracy"] = result["per_label_accuracy"]
        out[f"{split}_gate"] = result.get("gate")
        print(f"{split}: accuracy {result['accuracy']} on {result['n']} pairs "
              f"({', '.join(f'{k} {v}' for k, v in result['per_label_accuracy'].items())})", file=sys.stderr)

    out["per_label_accuracy"] = out["test_per_label_accuracy"]
    named = [(name, p.numel()) for name, p in model.named_parameters()]
    out["trainable_params"], out["total_params"] = count_params(named, head_numels)
    if not out["trainable_params"]:
        raise SystemExit(
            "computed 0 trainable parameters, so the metrics gate would reject this run.\n"
            f"  adapter: {args.adapter}\n"
            "  expected lora_* tensors plus the reward head; check that the adapter directory "
            "is the one the trainer wrote (run/adapter), not an empty or partial export."
        )
    if out["test_accuracy"] is None:
        raise SystemExit("the sealed test split scored nothing; check that test.jsonl is not empty")

    text = json.dumps(out, indent=2)
    if args.out:
        Path(args.out).write_text(text + "\n")
    return text


if __name__ == "__main__":
    main()
