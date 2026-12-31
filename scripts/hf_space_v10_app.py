import asyncio
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

import gradio as gr
import httpx
import spaces
from fastapi import Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.routing import APIRoute

# The helper ships beside this file; make that explicit so the import does not
# depend on the working directory the Space happens to start in.
_APP_DIR = Path(__file__).resolve().parent
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))
try:
    from lib.hf_batch_tokenize import LazyTokenizer, tokenize_batch_body as _tok_batch
except Exception:  # keep the Space bootable if the helper is not shipped
    LazyTokenizer = _tok_batch = None

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["TORCHDYNAMO_DISABLE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"

WORK = Path("/tmp/v10_minicheck")
BASELINE = WORK / "baseline"
FOUNDATION_DIR = BASELINE / "foundation"
DATA_DIR = WORK / "data"
PKG_DIR = WORK / "packages"
PKG_DIR.mkdir(parents=True, exist_ok=True)

FOUNDATION_HASH = "ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726"
ENGINE_HASH = "95436331aebd81ba5db9c21aa77fdf338cafbe270d574dd1299ab98a82f369bf"
TOKENIZER_HASH = "8bfb874b90f3b3ea9481289bf351eef77462f0935f526ea107f53789708cc5d4"
HF_REPO = "karadakash1/praman-minicheck-v10"
DS_BASE = f"https://huggingface.co/{HF_REPO}/resolve/main/datasets"

INTENT_SPECS = {
    "SANCTIONS_SCREENING_MATCH": {"train": "v10_sanctions_train.jsonl", "val": "v10_sanctions_val.jsonl"},
    "PURCHASE_ORDER_VERIFY": {"train": "v10_po_verify_train.jsonl", "val": "v10_po_verify_val.jsonl"},
    "B2B_IDENTITY_ENRICHMENT": {"train": "v10_b2b_identity_train.jsonl", "val": "v10_b2b_identity_val.jsonl"},
    "VULNERABILITY_TRIAGE": {"train": "v10_vuln_triage_train.jsonl", "val": "v10_vuln_triage_val.jsonl"},
    "INVOICE_LEDGER_RECONCILE": {"train": "v10_invoice_reconcile_train.jsonl", "val": "v10_invoice_reconcile_val.jsonl"},
    "CONTRACT_OBLIGATION_AUDIT": {"train": "v10_contract_obligation_train.jsonl", "val": "v10_contract_obligation_val.jsonl"},
    "DOCUMENT_AUTHENTICITY": {"train": "v10_document_authenticity_train.jsonl", "val": "v10_document_authenticity_val.jsonl"},
}

# Part 2 prose-v2 deltas, served beside the seven v10 packages above without touching them: a
# prose delta is different weights for a family that already exists, so it needs its own package
# file, its own port and its own intent key, and no change to any v10 filename or hash.
# INVOICE_LEDGER_RECONCILE is absent on purpose: its unseen OOD accuracy regressed 0.733 -> 0.600.
PROSE_V2_RELEASE = "https://github.com/VishAlgoDev/praman-desk/releases/download/part2-prose-v1"
PROSE_V2_SPECS = {
    "DOCUMENT_AUTHENTICITY_PROSE_V2": {
        "package": "DOCUMENT_AUTHENTICITY_PROSE_V2.safetensors",
        "url": f"{PROSE_V2_RELEASE}/DOCUMENT_AUTHENTICITY.safetensors",
        "family": "DOCUMENT_AUTHENTICITY",
    },
    "SANCTIONS_SCREENING_MATCH_PROSE_V2": {
        "package": "SANCTIONS_SCREENING_MATCH_PROSE_V2.safetensors",
        "url": f"{PROSE_V2_RELEASE}/SANCTIONS_SCREENING_MATCH.safetensors",
        "family": "SANCTIONS_SCREENING_MATCH",
    },
    "CONTRACT_OBLIGATION_AUDIT_PROSE_V2": {
        "package": "CONTRACT_OBLIGATION_AUDIT_PROSE_V2.safetensors",
        "url": f"{PROSE_V2_RELEASE}/CONTRACT_OBLIGATION_AUDIT.safetensors",
        "family": "CONTRACT_OBLIGATION_AUDIT",
    },
}

STATE = {
    "prep_done": False,
    "ready": False,
    "stage": "booting",
    "foundation_hash": FOUNDATION_HASH,
    "engine_hash": ENGINE_HASH,
    "tokenizer_hash": TOKENIZER_HASH,
    "adapters": {},
    "warm_intents": {},
    "ports": {},
    "prose_v2_warm_intents": {},
    "prose_v2_errors": {},
    "log": [],
}
_PROCS = {}
_LOCK = threading.Lock()
_TOKENIZER = {"lazy": LazyTokenizer(FOUNDATION_DIR / "tokenizer.json") if LazyTokenizer else None}


def get_tokenizer():
    """Tokenizer for turning caller text into the tokens the executor scores.

    A miss before the foundation finishes downloading is not remembered: the lazy
    loader retries while the file is absent and only caches a successful load.
    """
    if _TOKENIZER["lazy"] is None:
        return None
    return _TOKENIZER["lazy"].get()


def log(msg: str):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    STATE["log"] = (STATE["log"] + [line])[-150:]


def go_env():
    env = os.environ.copy()
    env["PATH"] = f"/tmp/go/bin:{env.get('PATH', '')}"
    env["GOPATH"] = "/tmp/gopath"
    env["GOCACHE"] = "/tmp/gocache"
    return env


def ensure_setup():
    with _LOCK:
        if STATE["prep_done"] and (FOUNDATION_DIR / "training-base" / "model.safetensors").exists() and (BASELINE / "adapterexec").exists():
            return
        WORK.mkdir(parents=True, exist_ok=True)
        DATA_DIR.mkdir(parents=True, exist_ok=True)

        STATE["stage"] = "cloning_baseline"
        # Pin to ABI 4 commit c619e4d49aad648ab1a51b5ae41526a9d86cb23b matching foundation_engine.wasm 95436331...
        if not (BASELINE / "float_runtime" / "train_adapter.py").exists():
            subprocess.run(
                "rm -rf baseline && git clone --depth 1 https://github.com/telegraphprotocol/telegraph-wasm-baseline.git baseline && git -C baseline fetch --depth 1 origin c619e4d49aad648ab1a51b5ae41526a9d86cb23b && git -C baseline checkout c619e4d49aad648ab1a51b5ae41526a9d86cb23b",
                shell=True, cwd=str(WORK), check=True,
            )

        STATE["stage"] = "downloading_ec915083_foundation"
        if not (FOUNDATION_DIR / "training-base" / "model.safetensors").exists():
            subprocess.run("bash scripts/download-foundation.sh foundation --training-base", shell=True, cwd=str(BASELINE), check=True)

        STATE["stage"] = "building_go_binaries"
        if not Path("/tmp/go/bin/go").exists():
            subprocess.run(
                "curl -sSL https://go.dev/dl/go1.25.7.linux-amd64.tar.gz -o /tmp/go.tgz && rm -rf /tmp/go && tar -C /tmp -xzf /tmp/go.tgz",
                shell=True, check=True,
            )
        env = go_env()
        for rel in ["pkg/scoring/catalog/catalog.go", "pkg/scoring/catalog/compiled_class.go"]:
            p = BASELINE / rel
            txt = p.read_text(encoding="utf-8")
            for ik in INTENT_SPECS:
                txt = "\n".join(ln for ln in txt.splitlines() if f'"{ik}":' not in ln) + "\n"
            if rel.endswith("catalog.go"):
                add_lines = "".join(f'\t"{ik}": {{}},\n' for ik in INTENT_SPECS)
                txt = txt.replace("var judgmentOrHybrid = map[string]struct{}{\n", "var judgmentOrHybrid = map[string]struct{}{\n" + add_lines)
            p.write_text(txt, encoding="utf-8")

        subprocess.run("go build -o adapterbuild ./cmd/adapterbuild", shell=True, cwd=str(BASELINE), env=env, check=True)
        subprocess.run("go build -o adapterexec ./cmd/adapterexec", shell=True, cwd=str(BASELINE), env=env, check=True)

        STATE["stage"] = "fetching_v10_datasets"
        for ik, spec in INTENT_SPECS.items():
            for key in ("train", "val"):
                fn = spec[key]
                dest = DATA_DIR / fn
                urllib.request.urlretrieve(f"{DS_BASE}/{fn}", str(dest))
            pkg_p = PKG_DIR / f"{ik}_v10.safetensors"
            meta_p = PKG_DIR / f"{ik}_v10.json"
            if not pkg_p.exists():
                try:
                    r_p = httpx.get(f"https://huggingface.co/{HF_REPO}/resolve/main/{ik}_v10.safetensors", follow_redirects=True, timeout=15.0)
                    if r_p.status_code == 200 and len(r_p.content) > 10000:
                        pkg_p.write_bytes(r_p.content)
                        r_m = httpx.get(f"https://huggingface.co/{HF_REPO}/resolve/main/{ik}_v10.json", follow_redirects=True, timeout=10.0)
                        if r_m.status_code == 200:
                            meta_p.write_text(r_m.text, encoding="utf-8")
                            STATE["adapters"][ik] = json.loads(r_m.text)
                except Exception:
                    pass

        STATE["prep_done"] = True
        STATE["stage"] = "ready"
        log("Setup complete: ec915083 foundation + Go adapterbuild/adapterexec ready.")

    # Outside the lock-protected block's early return, so a cached v10 setup still retries a
    # prose package that was missing when the Space last booted.
    fetch_prose_v2_packages()


def fetch_prose_v2_packages():
    """Download the prose-v2 deltas into PKG_DIR, recording why any of them is unavailable.

    The release is the permanent home of these weights, so a missing asset is recorded rather
    than raised: /health then names the intent and the HTTP status instead of the Space booting
    with a route that cannot answer.
    """
    for ik, spec in PROSE_V2_SPECS.items():
        dest = PKG_DIR / spec["package"]
        if dest.exists() and dest.stat().st_size > 10000:
            STATE["prose_v2_errors"].pop(ik, None)
            continue
        try:
            r = httpx.get(spec["url"], follow_redirects=True, timeout=60.0)
            if r.status_code == 200 and len(r.content) > 10000:
                dest.write_bytes(r.content)
                STATE["prose_v2_errors"].pop(ik, None)
                log(f"Fetched {spec['package']} ({len(r.content)} bytes) from {spec['url']}")
            else:
                STATE["prose_v2_errors"][ik] = f"HTTP {r.status_code} for {spec['url']}"
                log(f"PROSE_V2 unavailable {ik}: {STATE['prose_v2_errors'][ik]}")
        except Exception as exc:
            STATE["prose_v2_errors"][ik] = f"{type(exc).__name__}: {exc}"
            log(f"PROSE_V2 unavailable {ik}: {STATE['prose_v2_errors'][ik]}")


def _spawn_runner(intent_key: str, pkg_path: Path, port: int) -> int:
    """Start adapterexec on `port` for `pkg_path` and wait until it answers below 500."""
    env = go_env()
    env["FOUNDATION_MODEL_PATH"] = str(FOUNDATION_DIR / "foundation.json")
    env["FOUNDATION_MODEL_HASH"] = FOUNDATION_HASH
    env["FOUNDATION_MODEL_VERSION"] = "minicheck-deberta-v3-large"
    env["FOUNDATION_ENGINE_WASM_PATH"] = str(FOUNDATION_DIR / "foundation_engine.wasm")
    env["FOUNDATION_ENGINE_WASM_HASH"] = ENGINE_HASH
    proc = subprocess.Popen(
        [str(BASELINE / "adapterexec"), "--package", str(pkg_path), "--listen", f"127.0.0.1:{port}"],
        cwd=str(BASELINE), env=env,
    )
    _PROCS[intent_key] = proc
    STATE["ports"][intent_key] = port
    for _ in range(40):
        try:
            probe = httpx.post(
                f"http://127.0.0.1:{port}/runnable",
                json={"batch": [{"tokens": [1, 4118, 17526, 2]}]},
                timeout=3.0,
            )
            if probe.status_code < 500:
                return port
        except Exception:
            pass
        time.sleep(0.5)
    raise TimeoutError(f"adapterexec failed to bind {port} for {intent_key}")


def ensure_prose_v2_runner(intent_key: str) -> int:
    """Serve a prose-v2 delta on its own port, 18200 and up, apart from every v10 port."""
    spec = PROSE_V2_SPECS[intent_key]
    pkg_path = PKG_DIR / spec["package"]
    if not pkg_path.exists():
        raise FileNotFoundError(
            STATE["prose_v2_errors"].get(intent_key) or f"Package missing for {intent_key}"
        )
    existing = STATE["ports"].get(intent_key)
    if existing and _PROCS.get(intent_key) and _PROCS[intent_key].poll() is None:
        return existing
    port = 18200 + list(PROSE_V2_SPECS).index(intent_key)
    port = _spawn_runner(intent_key, pkg_path, port)
    STATE["prose_v2_warm_intents"][intent_key] = True
    return port


def _mark_cold(intent_key: str):
    STATE["ports"].pop(intent_key, None)
    STATE["warm_intents"].pop(intent_key, None)
    STATE["prose_v2_warm_intents"].pop(intent_key, None)


def ensure_runner(intent_key: str) -> int:
    intent_key = intent_key.upper().removesuffix("_V10")
    if intent_key in PROSE_V2_SPECS:
        return ensure_prose_v2_runner(intent_key)
    pkg_path = PKG_DIR / f"{intent_key}_v10.safetensors"
    if not pkg_path.exists():
        raise FileNotFoundError(f"Package missing for {intent_key}; train it first.")
    existing = STATE["ports"].get(intent_key)
    if existing and _PROCS.get(intent_key) and _PROCS[intent_key].poll() is None:
        return existing
    port = 18100 + list(INTENT_SPECS).index(intent_key)
    env = go_env()
    env["FOUNDATION_MODEL_PATH"] = str(FOUNDATION_DIR / "foundation.json")
    env["FOUNDATION_MODEL_HASH"] = FOUNDATION_HASH
    env["FOUNDATION_MODEL_VERSION"] = "minicheck-deberta-v3-large"
    env["FOUNDATION_ENGINE_WASM_PATH"] = str(FOUNDATION_DIR / "foundation_engine.wasm")
    env["FOUNDATION_ENGINE_WASM_HASH"] = ENGINE_HASH
    proc = subprocess.Popen(
        [str(BASELINE / "adapterexec"), "--package", str(pkg_path), "--listen", f"127.0.0.1:{port}"],
        cwd=str(BASELINE), env=env,
    )
    _PROCS[intent_key] = proc
    STATE["ports"][intent_key] = port
    for _ in range(40):
        try:
            probe = httpx.post(
                f"http://127.0.0.1:{port}/runnable",
                json={"batch": [{"tokens": [1, 4118, 17526, 2]}]},
                timeout=3.0,
            )
            # A bound-but-loading runner answers 5xx. Treating that as warm is how a
            # first request after cold boot reached the caller as a 500.
            if probe.status_code < 500:
                STATE["warm_intents"][intent_key] = True
                return port
        except Exception:
            pass
        time.sleep(0.5)
    raise TimeoutError(f"adapterexec failed to bind {port} for {intent_key}")


@spaces.GPU(duration=90)
def gpu_train_one(intent_key: str) -> dict:
    import traceback
    intent_key = intent_key.upper().removesuffix("_V10")
    spec = INTENT_SPECS[intent_key]
    run_dir = WORK / "runs" / intent_key
    if run_dir.exists():
        shutil.rmtree(run_dir)
    if str(BASELINE) not in sys.path:
        sys.path.insert(0, str(BASELINE))
    try:
        from float_runtime import train_adapter
        rc = train_adapter.main([
            "--intent", intent_key,
            "--data", str(DATA_DIR / spec["train"]),
            "--val-data", str(DATA_DIR / spec["val"]),
            "--base-model", str(FOUNDATION_DIR / "training-base"),
            "--out", str(run_dir),
            "--no-grad-checkpointing",
            "--batch-size", "8",
            "--grad-accum", "2",
            "--epochs", "2",
            "--lr", "1.5e-4",
            "--lora-rank", "8",
            "--lora-alpha", "16",
        ])
        if rc != 0:
            return {"ok": False, "error": f"train_adapter returned rc={rc}"}
        out_pkg = PKG_DIR / f"{intent_key}_v10.safetensors"
        subprocess.run([
            sys.executable, str(BASELINE / "tools" / "minicheck" / "export_adapter.py"),
            "--peft", str(run_dir / "adapter"),
            "--manifest", str(FOUNDATION_DIR / "foundation.json"),
            "--class", "judgment",
            "--intent", intent_key,
            "--max-tokens", "512",
            "--out", str(out_pkg),
        ], cwd=str(BASELINE), check=True)
        res = json.loads((run_dir / "result.json").read_text(encoding="utf-8"))
        return {"ok": True, "result": res, "pkg": str(out_pkg)}
    except BaseException as exc:
        if isinstance(exc, KeyboardInterrupt):
            raise
        return {"ok": False, "error": traceback.format_exc()}


def train_and_serve(intent_key: str):
    intent_key = (intent_key or "").strip().upper().removesuffix("_V10")
    if intent_key not in INTENT_SPECS:
        return {"ok": False, "error": f"Unknown intent {intent_key}"}
    ensure_setup()
    STATE["stage"] = f"training:{intent_key}"
    res = gpu_train_one(intent_key)
    if not res.get("ok"):
        STATE["stage"] = f"failed:{intent_key}"
        STATE["adapters"][intent_key] = res
        return res

    STATE["stage"] = f"scoring:{intent_key}"
    pkg_path = PKG_DIR / f"{intent_key}_v10.safetensors"
    out = subprocess.check_output([
        str(BASELINE / "adapterbuild"), "lora",
        "--intent", intent_key,
        "--package", str(pkg_path),
        "--foundation", str(FOUNDATION_DIR / "foundation.json"),
        "--score",
        "--engine", str(FOUNDATION_DIR / "foundation_engine.wasm"),
        "--engine-hash", ENGINE_HASH,
    ], cwd=str(BASELINE), env=go_env(), text=True)
    bmeta = json.loads([ln for ln in out.splitlines() if ln.strip().startswith("{")][-1])
    tmeta = res["result"]
    rec = {
        "ok": True,
        "intent": intent_key,
        "class": "judgment",
        "foundation_hash": FOUNDATION_HASH,
        "engine_hash": ENGINE_HASH,
        "tokenizer_hash": TOKENIZER_HASH,
        "val_accuracy": tmeta.get("pairwise_accuracy"),
        "val_loss": tmeta.get("val_loss"),
        "verdict": tmeta.get("verdict"),
        "keccak256": bmeta.get("keccak256"),
        "sha256": bmeta.get("sha256"),
        "build": bmeta,
    }
    (PKG_DIR / f"{intent_key}_v10.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")
    STATE["adapters"][intent_key] = rec
    ensure_runner(intent_key)
    STATE["ready"] = True
    STATE["stage"] = "ready"
    log(f"READY {intent_key}_V10: acc={rec['val_accuracy']} keccak={rec['keccak256']}")
    return rec


def boot_background():
    try:
        ensure_setup()
        for ik in INTENT_SPECS:
            if (PKG_DIR / f"{ik}_v10.safetensors").exists():
                try:
                    ensure_runner(ik)
                except Exception as exc:
                    log(f"Warm skip {ik}: {exc}")
        for ik, spec in PROSE_V2_SPECS.items():
            if (PKG_DIR / spec["package"]).exists():
                try:
                    ensure_runner(ik)
                except Exception as exc:
                    STATE["prose_v2_errors"][ik] = str(exc)
                    log(f"Warm skip {ik}: {exc}")
        STATE["ready"] = True
    except Exception as exc:
        STATE["stage"] = f"boot_error:{exc!r}"
        log(STATE["stage"])


async def ep_health():
    return JSONResponse(
        {
            "ok": STATE["prep_done"],
            "stage": STATE["stage"],
            "foundation_hash": FOUNDATION_HASH,
            "warm_intents": STATE["warm_intents"],
            "prose_v2_warm_intents": STATE["prose_v2_warm_intents"],
            "prose_v2_errors": STATE["prose_v2_errors"],
            "adapters": list(STATE["adapters"].keys()),
        },
        status_code=200 if STATE["prep_done"] else 503,
        headers={} if STATE["prep_done"] else {"Retry-After": "5"},
    )


async def ep_status():
    return JSONResponse(STATE)


async def ep_download(request: Request):
    raw = request.path_params["name"]
    p = PKG_DIR / raw
    if not p.exists():
        return JSONResponse({"error": "not found", "file": raw}, status_code=404)
    return FileResponse(str(p), filename=raw)


async def ep_runnable(request: Request) -> Response:
    raw_intent = (request.path_params.get("intent") or "SANCTIONS_SCREENING_MATCH").upper().removesuffix("_V10")
    if raw_intent not in INTENT_SPECS and raw_intent not in PROSE_V2_SPECS:
        return JSONResponse({"error": f"Unknown intent {raw_intent}"}, status_code=404)
    body = await request.body()
    # The executor scores token ids, not text: a batch item carrying only "prompt" or
    # "text" would reach it with no tokens and come back as a scoring failure.
    tokenizer = get_tokenizer()
    if tokenizer is not None and _tok_batch is not None:
        try:
            body = _tok_batch(body, tokenizer)
        except Exception as exc:
            log(f"tokenize passthrough for {raw_intent}: {exc}")
    try:
        # ensure_runner returns the cached port when that process is still alive, so
        # this is a liveness check rather than a respawn.
        port = await asyncio.to_thread(ensure_runner, raw_intent)
    except Exception as exc:
        return JSONResponse({"error": f"Runner unavailable for {raw_intent}: {exc}"}, status_code=503, headers={"Retry-After": "5"})
    async with httpx.AsyncClient(timeout=180.0) as client:
        try:
            upstream = await client.post(f"http://127.0.0.1:{port}/runnable", content=body, headers={"Content-Type": "application/json"})
        except httpx.TransportError as exc:
            # The runner died or restarted between the check and the call. Drop the stale
            # port, respawn once, and answer 503 rather than letting httpx surface as 500.
            log(f"upstream transport error for {raw_intent}: {exc!r}")
            _mark_cold(raw_intent)
            try:
                port = await asyncio.to_thread(ensure_runner, raw_intent)
                upstream = await client.post(f"http://127.0.0.1:{port}/runnable", content=body, headers={"Content-Type": "application/json"})
            except Exception as retry_exc:
                return JSONResponse({"error": f"Runner unavailable for {raw_intent}: {retry_exc}"}, status_code=503, headers={"Retry-After": "5"})
    return Response(content=upstream.content, status_code=upstream.status_code, media_type="application/json")


with gr.Blocks(title="Praman MiniCheck v10 (ec915083)") as demo:
    gr.Markdown(f"## Praman MiniCheck v10 Runner (`ec915083...`)")
    intent_in = gr.Textbox(label="Intent", value="SANCTIONS_SCREENING_MATCH")
    btn = gr.Button("Train & Serve v10")
    out = gr.JSON(value=STATE)
    btn.click(fn=train_and_serve, inputs=[intent_in], outputs=out, api_name="train_intent")


if __name__ == "__main__":
    threading.Thread(target=boot_background, daemon=True).start()
    fastapi_app, local_url, _ = demo.launch(server_name="0.0.0.0", ssr_mode=False, prevent_thread_lock=True)
    fastapi_app.router.routes.insert(0, APIRoute("/health", ep_health, methods=["GET"]))
    fastapi_app.router.routes.insert(0, APIRoute("/status", ep_status, methods=["GET"]))
    fastapi_app.router.routes.insert(0, APIRoute("/download/{name}", ep_download, methods=["GET"]))
    fastapi_app.router.routes.insert(0, APIRoute("/{intent}/runnable", ep_runnable, methods=["POST"]))
    fastapi_app.router.routes.insert(0, APIRoute("/{intent}", ep_runnable, methods=["POST"]))
    print("MiniCheck v10 runner live on", local_url, flush=True)
    while True:
        time.sleep(3600)
