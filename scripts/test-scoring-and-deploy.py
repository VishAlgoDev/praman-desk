#!/usr/bin/env python3
"""Unit checks for the GPU-side tooling: the scoring arithmetic and the deploy guard.

These cover the parts that decide whether a metrics file is honest and whether a
redeploy would break the Space. The model-loading path needs a GPU and the foundation
weights, so it is not exercised here — it fails loudly instead of guessing.
"""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
passed = 0


def ok(cond, label):
    global passed
    if not cond:
        print(f"FAIL  {label}")
        sys.exit(1)
    passed += 1
    print(f"PASS  {label}")


def load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


scorer = load("score_evaluator_lora", "scripts/score-evaluator-lora.py")
deploy = load("deploy_hf_space_bridge", "scripts/deploy-hf-space-bridge.py")

# Accuracy and per-label accuracy are arithmetic over reward differences, so they can
# be checked exactly without a model.
s = scorer.summarize(["A", "A", "B", "B"], [1.0, -1.0, 2.0, 3.0])
ok(s["accuracy"] == 0.75, "accuracy counts positive differences")
ok(s["n"] == 4, "pair count is reported")
ok(s["per_label_accuracy"] == {"A": 0.5, "B": 1.0}, "per-label accuracy splits by row label")

tie = scorer.summarize(["A"], [0.0])
ok(tie["accuracy"] == 0.0, "a zero difference is not a win")

empty = scorer.summarize([], [])
ok(empty["accuracy"] is None and empty["per_label_accuracy"] == {}, "no pairs yields no accuracy, not zero")

# The pin check decides whether the Space can tokenise at all after a redeploy.
ok(deploy.requirements_has_pin("tokenizers<1\n"), "exact pin is accepted")
ok(deploy.requirements_has_pin("tokenizers < 1  # bridge needs encode()\n"), "spaced pin with comment is accepted")
ok(deploy.requirements_has_pin("numpy\nTOKENIZERS<1.0\n"), "pin is matched case-insensitively")
ok(not deploy.requirements_has_pin("tokenizers>=1.0\n"), "a >=1 pin is rejected")
ok(not deploy.requirements_has_pin("transformers>=4.48\n"), "a missing pin is rejected")

# The deploy helper must find both code files and must not require weights.
files = deploy.check_local_files(ROOT)
ok(set(files) == {"app.py", "lib/hf_batch_tokenize.py"}, "deploy uploads exactly the two bridge files")
ok(all(p.exists() and p.stat().st_size > 0 for p in files.values()), "both bridge files exist and are non-empty")
ok(not any(".safetensors" in str(p) for p in files.values()), "deploy never uploads weights")

# The training wrapper must pass the sealed test split and accept reference-free rows;
# without both, a GPU run produces no test score or skips every row.
trainer = (ROOT / "scripts/train-evaluator-lora.py").read_text()
ok("--test-data" in trainer, "training wrapper gates on the sealed test split")
ok("--allow-no-reference" in trainer, "training wrapper accepts rows without a reference answer")
ok("result.json" in trainer, "training wrapper reads the trainer's result.json")
ok("sys.exit(2)" in trainer, "training wrapper fails loudly when no test score was produced")
ok('"query_proj", "value_proj"' in trainer, "metrics report the LoRA the trainer actually builds")

# CRLF guard: the datasets are hashed byte for byte, so a stray \r breaks every digest.
attrs = (ROOT / ".gitattributes").read_text()
ok("eval-data/**/*.jsonl text eol=lf" in attrs, ".gitattributes pins dataset line endings to LF")
bad = [p for p in (ROOT / "eval-data/part2").rglob("*.jsonl") if b"\r" in p.read_bytes()]
ok(not bad, "no dataset file contains a carriage return")
manifest = (ROOT / "eval-data/part2/manifest.json").read_bytes()
ok(b"\r" not in manifest, "manifest.json contains no carriage return")
ok(json.loads(manifest)["label_kind"] == "preference_pair", "manifest still declares preference pairs")

print(f"\n{passed}/{passed} GPU tooling assertions passed")
