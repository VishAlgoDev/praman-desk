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

# Trainable parameters are counted by name, not by requires_grad: the adapter is
# loaded frozen, so requires_grad is False everywhere and counting it reported zero,
# which made the metrics gate fail after a real training run.
named = [
    ("base_model.model.deberta.encoder.layer.0.attention.self.query_proj.lora_A.default.weight", 8 * 1024),
    ("base_model.model.deberta.encoder.layer.0.attention.self.query_proj.lora_B.default.weight", 8 * 1024),
    ("base_model.model.deberta.encoder.layer.0.attention.self.value_proj.lora_A.default.weight", 8 * 1024),
    ("base_model.model.deberta.encoder.layer.0.attention.self.value_proj.lora_B.default.weight", 8 * 1024),
    ("base_model.model.deberta.embeddings.word_embeddings.weight", 50_000_000),
]
trainable, total = scorer.count_params(named, [2048, 2])
ok(trainable == 32_768 + 2050, "trainable counts LoRA matrices plus the reward head")
ok(total == sum(n for _, n in named), "total counts every parameter")
ok(trainable > 0, "trainable is non-zero even though the adapter is frozen")
ok(trainable / total < 0.05, "a frozen-loaded LoRA still passes the gate's 5% ratio")
ok(scorer.count_params([("base.weight", 100)], [])[0] == 0, "a model with no LoRA counts zero trainable")

# Deberta-v3-large, r=8 on query_proj and value_proj across 24 layers: the share the
# gate will see after a real run.
real_lora = 24 * 2 * 2 * 8 * 1024
real_total = 435_000_000 + real_lora + 2050
ok(0 < real_lora / real_total < 0.05, f"real LoRA share is {100 * real_lora / real_total:.3f}%, inside the gate")
ok(scorer.is_lora_param("base_model.model.classifier.modules_to_save.default.weight") is False, "the head is not counted as LoRA")

# The bug was a counting method, so guard the method itself.
scorer_src = (ROOT / "scripts/score-evaluator-lora.py").read_text()
ok("if p.requires_grad)" not in scorer_src, "the scorer does not count trainable parameters by requires_grad")
ok("computed 0 trainable parameters" in scorer_src, "the scorer refuses to emit a zero trainable count")
ok("reward_head.pt" in scorer_src, "the scorer loads the reward head the trainer saves")
ok("run/adapter" in scorer_src, "the error message names the adapter directory the trainer writes")
ok("load_adapter" in scorer_src, "the adapter is loaded in place, not wrapped a second time")

# The trainer writes reward_head.pt inside <run>/adapter, which is where the scorer
# looks; assert the wrapper points the scorer at that directory.
trainer_src = (ROOT / "scripts/train-evaluator-lora.py").read_text()
ok("--adapter '{adapter_dir}'" in trainer_src, "the wrapper passes <run>/adapter to the scorer")

# Margin maths for the base-versus-tuned A/B. The margin is what separates an
# "it got the answer right" claim from "it separates the pair", and the expansion is
# the number a Track 2 submission would quote.
ms = scorer.margin_stats([1.0, 1.0, -1.0])
ok(ms["n"] == 3 and ms["accuracy"] == 0.6667, "margin stats count wins")
ok(abs(ms["mean_margin"] - 0.333333) < 1e-5, "margin stats average the differences")
ok(scorer.margin_stats([])["mean_margin"] is None, "no pairs yields no margin")

ok(scorer.margin_expansion(2.0, 3.0) == 50.0, "expansion is relative to the base margin")
ok(scorer.margin_expansion(-2.0, 2.0) == 200.0, "a negative base margin still gives a readable sign")
ok(scorer.margin_expansion(0.0, 5.0) is None, "expansion is undefined when the base margin is zero")
ok(scorer.margin_expansion(None, 5.0) is None, "expansion is undefined without a base margin")
ok(scorer.margin_expansion(1.0, 1.0) == 0.0, "no change is zero expansion")

# The A/B must not quote an expansion against a randomly initialised head.
scorer_src_ab = (ROOT / "scripts/score-evaluator-lora.py").read_text()
ok("classifier_head_shipped" in scorer_src_ab, "the A/B checks whether the base head is real")
ok("randomly-initialised" in scorer_src_ab, "the A/B records an untrained base head")
ok("--ab-base" in scorer_src_ab and "--ood-dir" in scorer_src_ab, "the A/B is a documented flag pair")

# The OOD set exists for all five intents with 60 rows each.
ood = ROOT / "eval-data/part2-ood"
for intent in ("PURCHASE_ORDER_VERIFY_GENERAL", "INVOICE_LEDGER_RECONCILE_GENERAL",
               "CONTRACT_OBLIGATION_AUDIT_GENERAL", "DOCUMENT_AUTHENTICITY_GENERAL",
               "SANCTIONS_SCREENING_MATCH_GENERAL"):
    rows = [json.loads(l) for l in (ood / f"{intent}.jsonl").read_text().splitlines() if l.strip()]
    ok(len(rows) == 60, f"{intent} has 60 OOD rows")
    ok(all(r["label_kind"] == "preference_pair" for r in rows), f"{intent} OOD rows are preference pairs")
    ok(all(json.loads(r["chosen"])["verdict"] == r["label"] for r in rows), f"{intent} chosen verdict matches the label")
    ok(all(json.loads(r["rejected"])["verdict"] != r["label"] for r in rows), f"{intent} rejected verdict differs")
    ok(b"\r" not in (ood / f"{intent}.jsonl").read_bytes(), f"{intent} OOD file has no carriage return")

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
