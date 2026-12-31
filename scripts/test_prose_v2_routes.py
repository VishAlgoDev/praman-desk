#!/usr/bin/env python3
"""Proves the prose-v2 routes were added without touching the seven v10 routes.

The Space image is the only place gradio, spaces, httpx and fastapi exist, so this
check does not import the app. It parses it instead: the module-level constant
assignments are evaluated in a bare namespace (they are literals and f-strings over
earlier constants), and the route functions are inspected as source text. That is
enough to pin the contract the registrations depend on -- v10 keys, filenames,
hashes and ports unchanged, three prose-v2 keys present with the published URLs.
"""
import ast
import urllib.error
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent / "hf_space_v10_app.py"
RELEASE = "https://github.com/VishAlgoDev/praman-desk/releases/download/part2-prose-v1"

V10_EXPECTED = {
    "SANCTIONS_SCREENING_MATCH": "sanctions",
    "PURCHASE_ORDER_VERIFY": "po_verify",
    "B2B_IDENTITY_ENRICHMENT": "b2b_identity",
    "VULNERABILITY_TRIAGE": "vuln_triage",
    "INVOICE_LEDGER_RECONCILE": "invoice_reconcile",
    "CONTRACT_OBLIGATION_AUDIT": "contract_obligation",
    "DOCUMENT_AUTHENTICITY": "document_authenticity",
}
PROSE_V2_EXPECTED = {
    "DOCUMENT_AUTHENTICITY_PROSE_V2": f"{RELEASE}/DOCUMENT_AUTHENTICITY.safetensors",
    "SANCTIONS_SCREENING_MATCH_PROSE_V2": f"{RELEASE}/SANCTIONS_SCREENING_MATCH.safetensors",
    "CONTRACT_OBLIGATION_AUDIT_PROSE_V2": f"{RELEASE}/CONTRACT_OBLIGATION_AUDIT.safetensors",
}
# The one prose delta that must stay out: unseen OOD accuracy regressed 0.733 -> 0.600.
EXCLUDED = "INVOICE_LEDGER_RECONCILE_PROSE_V2"

SOURCE = APP.read_text(encoding="utf-8")
TREE = ast.parse(SOURCE, filename=str(APP))

_failures = []
_passes = []
_warns = []


def check(name, fn):
    try:
        detail = fn()
        _passes.append(name)
        print(f"PASS {name}{f' -> {detail}' if detail else ''}")
    except AssertionError as exc:
        _failures.append(name)
        print(f"FAIL {name} -> {exc}")
    except Exception as exc:  # a crash in the check is a failure, not a skip
        _failures.append(name)
        print(f"FAIL {name} -> {type(exc).__name__}: {exc}")


def _constant_assignments(names):
    """Evaluate the module-level assignments to `names`, in order, without importing it."""
    allowed = set(names) | {"f"}
    kept = []
    for node in TREE.body:
        if not isinstance(node, ast.Assign):
            continue
        if not all(isinstance(t, ast.Name) and t.id in allowed for t in node.targets):
            continue
        for sub in ast.walk(node.value):
            if isinstance(sub, ast.Name) and sub.id not in allowed:
                raise AssertionError(f"constant assignment {node.targets[0].id} reads {sub.id!r}, which is not a constant")
        kept.append(node)
    ns = {}
    exec(compile(ast.Module(body=kept, type_ignores=[]), str(APP), "exec"), ns)  # noqa: S102 - literal constants only
    return ns


def _func_source(name):
    for node in TREE.body:
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return ast.get_source_segment(SOURCE, node) or ""
        if isinstance(node, ast.AsyncFunctionDef) and node.name == name:
            return ast.get_source_segment(SOURCE, node) or ""
    raise AssertionError(f"{name} is not defined")


CONSTANTS = _constant_assignments({
    "FOUNDATION_HASH", "ENGINE_HASH", "TOKENIZER_HASH",
    "INTENT_SPECS", "PROSE_V2_RELEASE", "PROSE_V2_SPECS", "STATE",
})
INTENT_SPECS = CONSTANTS["INTENT_SPECS"]
PROSE_V2_SPECS = CONSTANTS["PROSE_V2_SPECS"]


def v10_specs_unchanged():
    assert set(INTENT_SPECS) == set(V10_EXPECTED), f"v10 intent keys changed: {sorted(set(INTENT_SPECS) ^ set(V10_EXPECTED))}"
    for key, stem in V10_EXPECTED.items():
        spec = INTENT_SPECS[key]
        assert set(spec) == {"train", "val"}, f"{key} spec keys changed: {sorted(spec)}"
        assert spec["train"] == f"v10_{stem}_train.jsonl", f"{key} train file changed: {spec['train']}"
        assert spec["val"] == f"v10_{stem}_val.jsonl", f"{key} val file changed: {spec['val']}"
    return f"{len(INTENT_SPECS)} intents, train/val filenames unchanged"


def v10_ports_unchanged():
    assert "port = 18100 + list(INTENT_SPECS).index(intent_key)" in SOURCE, "the v10 port formula is not 18100 + index"
    assert 'PKG_DIR / f"{intent_key}_v10.safetensors"' in SOURCE, "the v10 package path changed"
    assert "https://huggingface.co/{HF_REPO}/resolve/main/{ik}_v10.safetensors" in SOURCE, "the v10 package URL changed"
    return "18100 + index, {intent}_v10.safetensors, HF URL"


def prose_keys_present():
    assert set(PROSE_V2_SPECS) == set(PROSE_V2_EXPECTED), f"prose-v2 keys are {sorted(PROSE_V2_SPECS)}"
    return ", ".join(sorted(PROSE_V2_SPECS))


def prose_urls_exact():
    for key, url in PROSE_V2_EXPECTED.items():
        assert PROSE_V2_SPECS[key]["url"] == url, f"{key} url is {PROSE_V2_SPECS[key]['url']}, expected {url}"
    assert CONSTANTS["PROSE_V2_RELEASE"] == RELEASE, f"release base is {CONSTANTS['PROSE_V2_RELEASE']}"
    return "3/3 URLs match the published release"


def excluded_delta_absent():
    assert EXCLUDED not in PROSE_V2_SPECS, f"{EXCLUDED} must not be served"
    assert "INVOICE_LEDGER_RECONCILE.safetensors" not in SOURCE, "the excluded delta is referenced in the app"
    return f"{EXCLUDED} absent"


def packages_do_not_collide():
    v10_pkgs = {f"{ik}_v10.safetensors" for ik in INTENT_SPECS}
    prose_pkgs = [spec["package"] for spec in PROSE_V2_SPECS.values()]
    assert len(set(prose_pkgs)) == len(prose_pkgs), f"duplicate prose package names: {prose_pkgs}"
    for key, spec in PROSE_V2_SPECS.items():
        assert spec["package"] == f"{key}.safetensors", f"{key} package is {spec['package']}"
        assert spec["package"] not in v10_pkgs, f"{key} would overwrite a v10 package"
        assert spec["family"] in INTENT_SPECS, f"{key} names family {spec['family']}, which has no v10 entry"
    assert not set(PROSE_V2_SPECS) & set(INTENT_SPECS), "a prose key shadows a v10 key"
    return f"{len(prose_pkgs)} packages, no v10 collision"


def prose_ports_distinct():
    assert "port = 18200 + list(PROSE_V2_SPECS).index(intent_key)" in SOURCE, "the prose port formula is not 18200 + index"
    v10_ports = set(range(18100, 18100 + len(INTENT_SPECS)))
    prose_ports = set(range(18200, 18200 + len(PROSE_V2_SPECS)))
    assert not v10_ports & prose_ports, "prose and v10 port ranges overlap"
    return f"v10 {min(v10_ports)}-{max(v10_ports)}, prose {min(prose_ports)}-{max(prose_ports)}"


def fetch_wired():
    setup = _func_source("ensure_setup")
    assert "fetch_prose_v2_packages()" in setup, "ensure_setup does not fetch the prose packages"
    fetch = _func_source("fetch_prose_v2_packages")
    assert 'spec["url"]' in fetch and "write_bytes" in fetch, "fetch does not write the package"
    assert "prose_v2_errors" in fetch, "fetch does not record why a package is unavailable"
    return "ensure_setup -> fetch_prose_v2_packages -> PKG_DIR"


def warm_and_route_wired():
    boot = _func_source("boot_background")
    assert "PROSE_V2_SPECS.items()" in boot, "boot_background does not warm the prose deltas"
    run = _func_source("ep_runnable")
    assert "raw_intent not in INTENT_SPECS and raw_intent not in PROSE_V2_SPECS" in run, "ep_runnable rejects prose intents"
    runner = _func_source("ensure_runner")
    assert "if intent_key in PROSE_V2_SPECS:" in runner, "ensure_runner does not dispatch prose intents"
    return "/{intent} and /{intent}/runnable accept both families"


def health_reports_both():
    health = _func_source("ep_health")
    assert '"warm_intents": STATE["warm_intents"]' in health, "warm_intents is no longer reported as before"
    assert '"prose_v2_warm_intents": STATE["prose_v2_warm_intents"]' in health, "prose_v2_warm_intents is not reported"
    assert '"prose_v2_errors": STATE["prose_v2_errors"]' in health, "prose_v2_errors is not reported"
    return "warm_intents kept, prose_v2_warm_intents and prose_v2_errors added"


def compiles():
    compile(SOURCE, str(APP), "exec")
    return f"{len(SOURCE.splitlines())} lines compile"


def asset_reachable(url):
    req = urllib.request.Request(url, method="GET", headers={"Range": "bytes=0-64"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, len(resp.read())
    except urllib.error.HTTPError as exc:
        return exc.code, 0
    except Exception as exc:
        return f"{type(exc).__name__}", 0


def probe_release_assets():
    """Passed per asset when the release serves bytes, warned when it does not.

    A missing asset makes the intent answer 503, so a green run here would be a lie about
    deployability. 206 is a success: the probe asks for bytes=0-64, so a ranged response is
    exactly what a downloadable asset returns.
    """
    missing = []
    for key, url in PROSE_V2_EXPECTED.items():
        status, size = asset_reachable(url)
        if status in (200, 206) and size > 0:
            print(f"PASS {key} -> HTTP {status}, {size} bytes from the release")
            continue
        missing.append(f"{key} (HTTP {status})")
        _warns.append(f"{key} HTTP {status}")
        print(f"WARN {key} -> HTTP {status}: asset not downloadable, the route answers 503 until it is uploaded")
    if missing:
        print(f"     {len(missing)} of {len(PROSE_V2_EXPECTED)} prose-v2 assets downloadable; upload them to {RELEASE}")


check("app compiles", compiles)
check("v10 INTENT_SPECS unchanged", v10_specs_unchanged)
check("v10 ports and packages unchanged", v10_ports_unchanged)
check("3 prose-v2 keys present", prose_keys_present)
check("prose-v2 URLs point at the release", prose_urls_exact)
check("excluded INVOICE delta absent", excluded_delta_absent)
check("prose packages do not collide with v10", packages_do_not_collide)
check("prose ports are distinct from v10", prose_ports_distinct)
check("ensure_setup fetches the prose packages", fetch_wired)
check("boot warms and routes accept prose intents", warm_and_route_wired)
check("health keeps warm_intents and adds prose_v2_*", health_reports_both)
probe_release_assets()

total = len(_passes) + len(_failures)
print(f"\n{len(_passes)}/{total} prose-v2 route checks passed" + (f", {len(_warns)} asset warning(s)" if _warns else ""))
raise SystemExit(1 if _failures else 0)
