#!/usr/bin/env python3
"""
Colab T4 / Linux batch trainer for Telegraph Season II (Dec 5 ec915083 foundation).
Downloads official telegraph-wasm-baseline (PR #11) + ec915083 foundation --training-base,
runs --check-data, trains LoRA-v2 adapters, exports .safetensors, validates & double-scores
bit-identically with ./adapterbuild lora --score, and uploads results to Hugging Face.
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["TORCHDYNAMO_DISABLE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "peft", "safetensors", "huggingface_hub", "transformers", "accelerate", "pyyaml"], check=True)
from huggingface_hub import HfApi

WORK = Path("/content/v10_work")
BASELINE = WORK / "baseline"
DATA = WORK / "data"
OUT = WORK / "runs"
for d in (WORK, DATA, OUT):
    d.mkdir(parents=True, exist_ok=True)

if not (BASELINE / "float_runtime" / "train_adapter.py").exists():
    subprocess.run("rm -rf baseline && git clone --depth 1 https://github.com/telegraphprotocol/telegraph-wasm-baseline.git baseline", shell=True, cwd=str(WORK), check=True)

if not Path("/tmp/go/bin/go").exists():
    subprocess.run("curl -sSL https://go.dev/dl/go1.25.7.linux-amd64.tar.gz -o /tmp/go.tgz && rm -rf /tmp/go && tar -C /tmp -xzf /tmp/go.tgz", shell=True, check=True)

env = os.environ.copy()
env["PATH"] = f"/tmp/go/bin:{env.get('PATH', '')}"
env["GOPATH"] = "/tmp/gopath"
env["GOCACHE"] = "/tmp/gocache"

if not (BASELINE / "foundation" / "training-base" / "model.safetensors").exists():
    subprocess.run("bash scripts/download-foundation.sh foundation --training-base", shell=True, cwd=str(BASELINE), env=env, check=True)

# Align local offline catalog.go / compiled_class.go with Devnode's on-chain `judgment` class for target intents
TARGET_INTENT_NAMES = [
    "SANCTIONS_SCREENING_MATCH",
    "PURCHASE_ORDER_VERIFY",
    "B2B_IDENTITY_ENRICHMENT",
    "VULNERABILITY_TRIAGE",
    "INVOICE_LEDGER_RECONCILE",
]
for rel in ["pkg/scoring/catalog/catalog.go", "pkg/scoring/catalog/compiled_class.go"]:
    p = BASELINE / rel
    txt = p.read_text(encoding="utf-8")
    for iname in TARGET_INTENT_NAMES:
        txt = "\n".join(ln for ln in txt.splitlines() if f'"{iname}":' not in ln) + "\n"
    if rel.endswith("catalog.go"):
        add_lines = "".join(f'\t"{iname}": {{}},\n' for iname in TARGET_INTENT_NAMES)
        txt = txt.replace(
            "var judgmentOrHybrid = map[string]struct{}{\n",
            "var judgmentOrHybrid = map[string]struct{}{\n" + add_lines,
        )
    p.write_text(txt, encoding="utf-8")

subprocess.run("go build -o adapterbuild ./cmd/adapterbuild", shell=True, cwd=str(BASELINE), env=env, check=True)

F_HASH = "ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726"
E_HASH = "7927d9c857e575ac21b3f2a7b6d5b2fa0d1af8f2c8dd68ef75078ff56ef9a5e8"
T_HASH = "8bfb874b90f3b3ea9481289bf351eef77462f0935f526ea107f53789708cc5d4"

HF_REPO = os.environ.get("HF_REPO", "karadakash1/praman-minicheck-v10")
DS_BASE = f"https://huggingface.co/{HF_REPO}/resolve/main/datasets"
api = HfApi(token=os.environ["HF_TOKEN"])
api.create_repo(HF_REPO, repo_type="model", exist_ok=True)

TARGETS = [
    ("SANCTIONS_SCREENING_MATCH", "judgment", "v10_sanctions"),
    ("PURCHASE_ORDER_VERIFY", "judgment", "v10_po_verify"),
    ("B2B_IDENTITY_ENRICHMENT", "judgment", "v10_b2b_identity"),
    ("VULNERABILITY_TRIAGE", "judgment", "v10_vuln_triage"),
    ("INVOICE_LEDGER_RECONCILE", "judgment", "v10_invoice_reconcile"),
]

summary = {}
for intent, cls_name, ds_prefix in TARGETS:
    t0 = time.time()
    tr_p = DATA / f"{ds_prefix}_train.jsonl"
    va_p = DATA / f"{ds_prefix}_val.jsonl"
    urllib.request.urlretrieve(f"{DS_BASE}/{ds_prefix}_train.jsonl", str(tr_p))
    urllib.request.urlretrieve(f"{DS_BASE}/{ds_prefix}_val.jsonl", str(va_p))

    run_dir = OUT / intent
    if run_dir.exists():
        shutil.rmtree(run_dir)
    pkg_out = run_dir / f"{intent}_v10.safetensors"

    # 1) Dataset gate
    subprocess.run(
        [sys.executable, "-m", "float_runtime.train_adapter", "--intent", intent, "--data", str(tr_p), "--val-data", str(va_p), "--base-model", "foundation/training-base", "--check-data"],
        cwd=str(BASELINE), env=env, check=True,
    )

    # 2) Train LoRA on ec915083 foundation (PyTorch checkpoint)
    subprocess.run(
        [
            sys.executable, "-m", "float_runtime.train_adapter",
            "--intent", intent,
            "--data", str(tr_p),
            "--val-data", str(va_p),
            "--base-model", "foundation/training-base",
            "--out", str(run_dir),
            "--epochs", "3",
            "--batch-size", "4",
            "--grad-accum", "4",
            "--lr", "1e-4",
            "--lora-rank", "8",
            "--lora-alpha", "16",
        ],
        cwd=str(BASELINE), env=env, check=True,
    )

    # 3) Export plain lora-v2 package
    subprocess.run(
        [
            sys.executable, "tools/minicheck/export_adapter.py",
            "--peft", str(run_dir / "adapter"),
            "--manifest", "foundation/foundation.json",
            "--class", cls_name,
            "--intent", intent,
            "--max-tokens", "512",
            "--out", str(pkg_out),
        ],
        cwd=str(BASELINE), env=env, check=True,
    )

    # 4) Validate + bit-exact WASM double score
    proc = subprocess.run(
        [
            str(BASELINE / "adapterbuild"), "lora",
            "--intent", intent,
            "--package", str(pkg_out),
            "--foundation", "foundation/foundation.json",
            "--score",
            "--engine", "foundation/foundation_engine.wasm",
            "--engine-hash", E_HASH,
        ],
        cwd=str(BASELINE), env=env, check=True, text=True, capture_output=True,
    )
    build_meta = json.loads(proc.stdout)
    res_meta = json.loads((run_dir / "result.json").read_text())
    meta = {
        "intent": intent,
        "class": cls_name,
        "foundation_hash": F_HASH,
        "engine_hash": E_HASH,
        "tokenizer_hash": T_HASH,
        "verdict": res_meta.get("verdict"),
        "val_accuracy": res_meta.get("pairwise_accuracy") or res_meta.get("accuracy"),
        "keccak256": build_meta.get("keccak256") or build_meta.get("adapter_keccak256") or build_meta.get("hash"),
        "adapter_sha256": build_meta.get("sha256"),
        "elapsed_sec": round(time.time() - t0, 1),
        "build": build_meta,
    }
    meta_out = run_dir / f"{intent}_v10.json"
    meta_out.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    api.upload_file(path_or_fileobj=str(pkg_out), path_in_repo=f"{intent}_v10.safetensors", repo_id=HF_REPO, repo_type="model")
    api.upload_file(path_or_fileobj=str(meta_out), path_in_repo=f"{intent}_v10.json", repo_id=HF_REPO, repo_type="model")
    api.upload_file(path_or_fileobj=str(run_dir / "result.json"), path_in_repo=f"{intent}_v10.result.json", repo_id=HF_REPO, repo_type="model")
    summary[intent] = meta
    print(f"DONE {intent}: acc={meta['val_accuracy']} keccak={meta['keccak256']} elapsed={meta['elapsed_sec']}s")

sum_path = WORK / "v10_summary.json"
sum_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
api.upload_file(path_or_fileobj=str(sum_path), path_in_repo="v10_summary.json", repo_id=HF_REPO, repo_type="model")
print("ALL V10 ADAPTERS COMPLETE")
