#!/usr/bin/env python3
"""Tests for the two evaluator-script fixes: base-model resolution and score hand-off.

Why these exist: the trainer scored its adapter against <baseline>/foundation (the ONNX export)
while training started from foundation/training-base, and it parsed the scorer's stdout as JSON.
Both faults were silent — the run ended with no sealed-test number and exit 2, which reads like a
scoring bug rather than a path bug. These pin the behaviour that made the run fail.

Run: python3 scripts/test-evaluator-scripts.py
"""
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
results = []


def ok(cond, name, detail=""):
    results.append((bool(cond), name, detail))


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


score = load("score_mod", "score-evaluator-lora.py")
train = load("train_mod", "train-evaluator-lora.py")

# --- resolve_base_model ---------------------------------------------------------------------
with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    (base / "foundation" / "training-base").mkdir(parents=True)
    (base / "foundation" / "training-base" / "model.safetensors").write_text("{}")

    got = score.resolve_base_model("foundation/training-base", base)
    ok(got == base / "foundation" / "training-base",
       "a relative --base-model resolves against --baseline", str(got))

    # Not Path("/tmp/..."): on Windows that has no drive and is not absolute, so the check would
    # pass on Linux and fail there for a reason that has nothing to do with the resolver.
    absolute = (Path(tempfile.gettempdir()) / "somewhere" / "else").resolve()
    ok(score.resolve_base_model(str(absolute), base) == absolute,
       "an absolute --base-model is left alone")

    ok(score.resolve_base_model(None, base) == base / "foundation" / "training-base",
       "the default prefers foundation/training-base when it exists")

    ok(score.resolve_base_model(None, base, base / "elsewhere") == base / "elsewhere",
       "a runtime TRAINING_BASE_DIR wins over the default")

with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    (base / "foundation").mkdir()
    ok(score.resolve_base_model(None, base) == base / "foundation",
       "without training-base the default falls back to foundation")

# The trainer passes this exact string; it must not resolve against the caller's cwd.
with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    (base / "foundation" / "training-base").mkdir(parents=True)
    cwd_before = Path.cwd()
    got = score.resolve_base_model("foundation/training-base", base)
    ok(not str(got).startswith(str(cwd_before)),
       "the resolved path does not depend on the working directory", str(got))

# --- run_with_clean_stdout ------------------------------------------------------------------
def noisy():
    print("Some weights were not initialized from the model checkpoint")
    return '{"val_accuracy": 0.9375}'


out, err = io.StringIO(), io.StringIO()
with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
    payload = score.run_with_clean_stdout(noisy)
ok(out.getvalue() == "", "stdout stays empty while the scorer works", repr(out.getvalue()))
ok("not initialized" in err.getvalue(), "library noise is redirected to stderr")
ok(json.loads(payload)["val_accuracy"] == 0.9375, "the payload still comes back intact")

# --- parse_args -----------------------------------------------------------------------------
args = score.parse_args(["--intent", "PURCHASE_ORDER_VERIFY_GENERAL",
                         "--adapter", "a", "--base-model", "foundation/training-base"])
ok(args.base_model == "foundation/training-base", "the scorer accepts --base-model")
ok(score.parse_args(["--intent", "PURCHASE_ORDER_VERIFY_GENERAL"]).base_model is None,
   "--base-model defaults to None so the runtime default still applies")

# --- gate_failures --------------------------------------------------------------------------
gate_text = """dataset gate: FAIL (92 pairs)
  unique negatives    1.1%
  largest single neg  100.0%
  x only 1 unique 'rejected' answers in 92 pairs (1.1% < 80%): the model can memorise them
  x one 'rejected' answer is reused in 92/92 pairs (100.0% > 2%)
  ! 92/92 pairs have no reference
Traceback (most recent call last):
  raise TrainError("the dataset gate failed")
"""
fails = train.gate_failures(gate_text)
ok(len(fails) == 2, "only the gate's own failure lines are extracted", str(fails))
ok(fails[0].startswith("only 1 unique"), "the failure text is kept verbatim")
ok(not any("Traceback" in f for f in fails), "a traceback is not mistaken for a failure")
ok(train.gate_failures("dataset gate: PASS (288 pairs)\n  unique negatives 100.0%\n") == [],
   "a passing gate yields no failures")

# --- read_scores ----------------------------------------------------------------------------
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "scores.json"
    path.write_text(json.dumps({"test_accuracy": 0.8375, "val_accuracy": 0.9}))
    got = train.read_scores(path, stderr_text="progress: scoring val")
    ok(got["test_accuracy"] == 0.8375, "scores are read from the file the scorer wrote")

    missing = Path(tmp) / "absent.json"
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        got = train.read_scores(missing, stderr_text="scorer exploded")
    ok(got == {}, "a missing scores file yields no scores instead of a traceback")
    ok("scorer exploded" in err.getvalue(), "the scorer's stderr is surfaced when it wrote nothing")
    ok("was not written" in err.getvalue(), "the warning names the file that is missing")

    broken = Path(tmp) / "broken.json"
    broken.write_text("{not json")
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        got = train.read_scores(broken)
    ok(got == {}, "a malformed scores file is reported, not raised")

# --- the reward head is found under peft's ModulesToSaveWrapper -----------------------------
# peft renames the head to `<head>.modules_to_save.default` when it is attached, so a suffix
# test that only knows "classifier"/"score" finds no head and the scorer dies with
# "no two-class classifier head found in the loaded model". The trainer then reports exit 2.
ok(score.is_reward_head_name("classifier"), "a plain classifier head is recognised")
ok(score.is_reward_head_name("score"), "a plain score head is recognised")
ok(score.is_reward_head_name("classifier.modules_to_save.default"),
   "the head peft renames to modules_to_save.default is recognised")
ok(score.is_reward_head_name("base_model.model.score.modules_to_save.default"),
   "a nested wrapped head is recognised")
ok(not score.is_reward_head_name("modules_to_save.default"),
   "a wrapper with no head in its name is not mistaken for the head")
ok(not score.is_reward_head_name("classifier.lora_A.default"),
   "a LoRA child of the head is not mistaken for the head")

ok(score.is_reward_head_key("classifier.weight"), "a plain head checkpoint key is recognised")
ok(score.is_reward_head_key("base_model.model.classifier.modules_to_save.default.weight"),
   "a wrapped head checkpoint key counts as shipping a head")
ok(score.is_reward_head_key("score.modules_to_save.default.bias"),
   "the wrapped head bias key is recognised")
ok(not score.is_reward_head_key("base_model.model.lora_A.default.weight"),
   "a LoRA checkpoint key is not mistaken for a head")

score_src = (HERE / "score-evaluator-lora.py").read_text()
ok("is_reward_head_name(name)" in score_src,
   "the head lookup uses the shared predicate instead of an inline suffix test")
ok('name.endswith("classifier") or name.endswith("score")' not in score_src,
   "the inline suffix test that missed the wrapped head is gone")

# --- scoring runs on the GPU when one is present -------------------------------------------
# build_model leaves the model on CPU. A DeBERTa-v3-Large scored on CPU took over six minutes
# per intent with the GPU idle, which is indistinguishable from a hung run.
class _FakeCuda:
    def __init__(self, available):
        self._available = available

    def is_available(self):
        if isinstance(self._available, Exception):
            raise self._available
        return self._available


class _FakeTorch:
    def __init__(self, available):
        self.cuda = _FakeCuda(available)


ok(score.select_device(_FakeTorch(True)) == "cuda",
   "the scorer selects cuda when torch reports one")
ok(score.select_device(_FakeTorch(False)) == "cpu",
   "the scorer selects cpu when no GPU is present")
ok(score.select_device(_FakeTorch(RuntimeError("no driver"))) == "cpu",
   "a failing cuda probe falls back to cpu instead of raising")

# Both sides of the A/B must move, or the comparison runs on two different devices.
load_model_src = score_src.split("def load_model(", 1)[1].split("\ndef ", 1)[0]
ok(load_model_src.count('.to(device)') >= 2,
   "load_model moves both the base and the tuned model to the scoring device",
   f"{load_model_src.count('.to(device)')} move(s)")
ok(load_model_src.count("select_device(torch)") == 1,
   "load_model picks the device once, before building either side")

# --- the trainer passes the same base model it trained from --------------------------------
src = (HERE / "train-evaluator-lora.py").read_text()
ok("--base-model foundation/training-base" in src,
   "the trainer tells the scorer which weights it trained from")
ok("json.loads(scored.stdout)" not in src,
   "the trainer no longer parses the scorer's stdout as JSON")
ok("run_trainer(" in src, "the trainer streams the runtime and reports gate failures itself")

failed = [r for r in results if not r[0]]
for good, name, detail in results:
    print(f"{'PASS' if good else 'FAIL'}  {name}" + (f" -> {detail}" if detail and not good else ""))
print(f"\n{len(results) - len(failed)}/{len(results)} evaluator script checks passed")
sys.exit(1 if failed else 0)
