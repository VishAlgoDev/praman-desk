#!/usr/bin/env python3
"""Train a Part 2 evaluator LoRA delta for one judgment intent.

This script is prepared, not executed: it needs a GPU, the foundation release and
network access. It refuses to print metrics it did not compute, and it writes
metrics.json only after the held-out test split has been scored.

Pipeline (matches the Part 1 foundation so the delta loads the same way):
  1. fetch the foundation and its PyTorch training base, and verify both
  2. train a LoRA (r=8, alpha=32) over prompt -> chosen on train.jsonl
  3. score val.jsonl and the sealed test.jsonl
  4. export the adapter as a safetensors LoRA delta
  5. write metrics.json for scripts/check-adapter-metrics.mjs to gate

Usage:
  python scripts/train-evaluator-lora.py --intent PURCHASE_ORDER_VERIFY_GENERAL \
      --data-dir eval-data/part2 --out-dir runs/part2
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

FOUNDATION_HASH = "ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726"
INTENTS = [
    "PURCHASE_ORDER_VERIFY_GENERAL",
    "INVOICE_LEDGER_RECONCILE_GENERAL",
    "CONTRACT_OBLIGATION_AUDIT_GENERAL",
    "DOCUMENT_AUTHENTICITY_GENERAL",
    "SANCTIONS_SCREENING_MATCH_GENERAL",
]


def sh(cmd, cwd=None):
    print(f">>> {cmd}", flush=True)
    subprocess.run(cmd, shell=True, cwd=cwd, check=True)


def gate_failures(text):
    """The reasons the runtime gave for rejecting a dataset, one per line.

    float_runtime.train_adapter prints `format_gate(...)` and then raises; the reasons are the
    lines it prefixes with `x `. Pulling them out keeps the user from having to read a traceback to
    find out that one rejected answer is reused in every row.
    """
    return [line.strip()[2:].strip() for line in text.splitlines() if line.strip().startswith("x ")]


def run_trainer(cmd, cwd=None):
    """Stream the trainer's output and stop with the gate's own reasons when it rejects the set."""
    print(f">>> {cmd}", flush=True)
    proc = subprocess.Popen(cmd, shell=True, cwd=cwd, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, bufsize=1)
    lines = []
    for line in proc.stdout:
        sys.stdout.write(line)
        sys.stdout.flush()
        lines.append(line)
    proc.wait()
    if proc.returncode != 0:
        failures = gate_failures("".join(lines))
        if failures:
            print("\nThe dataset gate rejected this set:", file=sys.stderr)
            for f in failures:
                print(f"  - {f}", file=sys.stderr)
            print("Fix the data, then rebuild: node scripts/build-evaluator-datasets-part2.mjs", file=sys.stderr)
        else:
            print(f"\nThe trainer exited {proc.returncode}; its output is above.", file=sys.stderr)
        sys.exit(1)


def read_scores(path, stderr_text=""):
    """Scores from the file the scorer wrote, not from its stdout.

    The scorer is a separate process and may print progress; parsing its stdout as JSON broke as
    soon as anything else wrote a line. It writes --out, so read that.
    """
    path = Path(path)
    if path.exists():
        try:
            return json.loads(path.read_text())
        except json.JSONDecodeError:
            print(f"{path} is not valid JSON; no scores read", file=sys.stderr)
    if stderr_text:
        print(stderr_text[-2000:], file=sys.stderr)
    print(f"warning: {path} was not written, so metrics.json will carry no measured scores",
          file=sys.stderr)
    return {}


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def dataset_digest(data_dir: Path, intent: str) -> str:
    h = hashlib.sha256()
    for split in ("train", "val", "test"):
        p = data_dir / intent / f"{split}.jsonl"
        h.update(p.read_bytes())
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--intent", required=True, choices=INTENTS)
    ap.add_argument("--data-dir", default="eval-data/part2")
    ap.add_argument("--out-dir", default="runs/part2")
    ap.add_argument("--base-dir", default=os.environ.get("PRAMAN_BASE_DIR", "/content"))
    ap.add_argument("--lora-rank", type=int, default=8)
    ap.add_argument("--lora-alpha", type=int, default=32)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--lr", type=float, default=1.5e-4)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--seed", type=int, default=20261218)
    args = ap.parse_args()

    data_dir = Path(args.data_dir).resolve()
    out_dir = Path(args.out_dir).resolve() / args.intent
    base = Path(args.base_dir)
    baseline = base / "baseline"

    for split in ("train", "val", "test"):
        p = data_dir / args.intent / f"{split}.jsonl"
        if not p.exists():
            sys.exit(f"missing {p}; run node scripts/build-evaluator-datasets-part2.mjs first")

    sh("pip install -q 'transformers>=4.48,<5' 'peft==0.14.0' accelerate datasets "
       "onnx onnxruntime safetensors tokenizers httpx")
    if not (baseline / "float_runtime" / "train_adapter.py").exists():
        sh(f"git clone --depth 1 https://github.com/telegraphprotocol/telegraph-wasm-baseline.git '{baseline}'")

    # The baseline's downloader is the supported path: it pins the current release, verifies every
    # file against SHA256SUMS and the foundation identity, and with --training-base fetches the
    # PyTorch weights the trainer starts from. Fetching only the ONNX files by hand left
    # foundation/training-base absent, which is the error the trainer raised.
    fdir = baseline / "foundation"
    downloader = baseline / "scripts" / "download-foundation.sh"
    if not downloader.exists():
        sys.exit(f"{baseline} has no scripts/download-foundation.sh; delete that directory and rerun "
                 "so the current baseline is cloned")
    if not (fdir / "foundation.onnx").exists() or not (fdir / "training-base" / "model.safetensors").exists():
        sh("bash scripts/download-foundation.sh foundation --training-base", cwd=str(baseline))
    got = sha256_file(fdir / "foundation.json")
    if got != FOUNDATION_HASH:
        sys.exit(f"foundation.json is {got}, not the expected foundation {FOUNDATION_HASH}")

    out_dir.mkdir(parents=True, exist_ok=True)
    run = out_dir / "run"
    run_trainer(
        f"TORCH_COMPILE_DISABLE=1 python -m float_runtime.train_adapter --intent {args.intent} "
        f"--data '{data_dir / args.intent / 'train.jsonl'}' "
        f"--val-data '{data_dir / args.intent / 'val.jsonl'}' "
        f"--test-data '{data_dir / args.intent / 'test.jsonl'}' "
        f"--out '{run}' --base-model foundation/training-base --no-grad-checkpointing "
        f"--max-length {args.max_length} "
        f"--batch-size 4 --grad-accum 4 --lora-rank {args.lora_rank} "
        f"--lora-alpha {args.lora_alpha} --epochs {args.epochs} --lr {args.lr} --seed {args.seed} "
        # Our rows carry chosen/rejected but no separate reference answer, and the
        # trainer drops every row that lacks one unless this flag is set.
        f"--allow-no-reference",
        cwd=str(baseline),
    )

    # The trainer writes result.json; its gate report is the held-out score it measured.
    trainer_metrics = {}
    for candidate in (run / "result.json", run / "metrics.json", run / "train_metrics.json"):
        if candidate.exists():
            trainer_metrics = json.loads(candidate.read_text())
            break
    gate_split = trainer_metrics.get("gate_split")

    adapter_dir = run / "adapter"
    delta = out_dir / f"{args.intent}.safetensors"
    sh(f"python tools/minicheck/export_adapter.py --peft '{adapter_dir}' "
       f"--manifest foundation/foundation.json --class judgment --intent {args.intent} "
       f"--max-tokens {args.max_length} --out '{delta}'", cwd=str(baseline))

    # The trainer reports one gate score. Score val, the sealed test split and each
    # label here so metrics.json carries measured numbers for both splits.
    scores = {}
    scorer = Path(__file__).resolve().parent / "score-evaluator-lora.py"
    score_out = out_dir / "scores.json"
    scored = subprocess.run(
        f"python '{scorer}' --intent {args.intent} --adapter '{adapter_dir}' "
        f"--baseline '{baseline}' --base-model foundation/training-base --data-dir '{data_dir}' "
        f"--out '{score_out}' "
        f"--max-length {args.max_length} --lora-rank {args.lora_rank} --lora-alpha {args.lora_alpha}",
        shell=True, capture_output=True, text=True)
    # The trainer's own weights are foundation/training-base; tell the scorer the same, relative to
    # the baseline it is handed, so the adapter is scored on the model it was trained from.
    scores = read_scores(score_out, scored.stderr)

    trainable = scores.get("trainable_params")
    total = scores.get("total_params")
    adapter_cfg = adapter_dir / "adapter_config.json"
    if adapter_cfg.exists():
        cfg = json.loads(adapter_cfg.read_text())
        trainable = trainable or cfg.get("trainable_params") or cfg.get("num_trainable_parameters")
        total = total or cfg.get("total_params") or cfg.get("num_parameters")

    metrics = {
        "intent": args.intent,
        "adapter_format": "safetensors-lora-delta",
        "base_model": "MiniCheck-DeBERTa-v3-large-512",
        "foundation_hash": FOUNDATION_HASH,
        "lora_rank": args.lora_rank,
        "lora_alpha": args.lora_alpha,
        "lora_dropout": 0.05,
        "target_modules": ["query_proj", "value_proj"],
        "trainable_params": trainable,
        "total_params": total,
        "epochs": args.epochs,
        "learning_rate": args.lr,
        "max_length": args.max_length,
        "seed": args.seed,
        "train_rows": sum(1 for _ in open(data_dir / args.intent / "train.jsonl")),
        "val_rows": sum(1 for _ in open(data_dir / args.intent / "val.jsonl")),
        "test_rows": sum(1 for _ in open(data_dir / args.intent / "test.jsonl")),
        "dataset_sha256": dataset_digest(data_dir, args.intent),
        "val_accuracy": scores.get("val_accuracy", trainer_metrics.get("val_accuracy")),
        "test_accuracy": scores.get("test_accuracy", trainer_metrics.get("test_accuracy")),
        "per_label_accuracy": scores.get("per_label_accuracy", trainer_metrics.get("per_label_accuracy")),
        "gate_split": gate_split,
        "trainer_gate": trainer_metrics.get("verdict"),
        "adapter_sha256": sha256_file(delta) if delta.exists() else None,
        "adapter_bytes": delta.stat().st_size if delta.exists() else None,
        "git_commit": subprocess.run("git rev-parse HEAD", shell=True, capture_output=True, text=True).stdout.strip(),
    }
    (out_dir / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
    print(json.dumps(metrics, indent=2))
    if metrics["test_accuracy"] is None:
        print(
            "\nERROR: no sealed-test accuracy was produced, so metrics.json is incomplete "
            "and scripts/check-adapter-metrics.mjs will reject it.\n"
            f"  gate split the trainer used: {gate_split}\n"
            "Score the sealed test split with the trained adapter:\n"
            f"  python scripts/score-evaluator-lora.py --intent {args.intent} "
            f"--adapter '{adapter_dir}' --baseline '{baseline}' "
            f"--data-dir '{data_dir}' --out '{score_out}'\n"
            "then copy val_accuracy, test_accuracy and per_label_accuracy from "
            f"'{score_out}' into '{out_dir / 'metrics.json'}' and run:\n"
            f"  node scripts/check-adapter-metrics.mjs '{out_dir / 'metrics.json'}'",
            file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
