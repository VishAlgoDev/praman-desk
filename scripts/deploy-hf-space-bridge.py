#!/usr/bin/env python3
"""Push the tokenize bridge to the evaluator Space without touching the adapters.

The Space answers "score called with no tokens" because its /{intent} route forwards
caller text to an executor that only scores token ids. This uploads the two files
that fix it — app.py and lib/hf_batch_tokenize.py — and confirms the requirements pin
`tokenizers<1`, which is what the bridge needs (`Tokenizer.encode` was removed in
1.0.0).

It never uploads or deletes weights: the .safetensors adapters stay as they are, so a
redeploy cannot break a registered adapter or spend anything on-chain.

The token comes from HF_TOKEN (environment or Colab Secrets) and is never written to
disk, echoed, or committed.

Usage:
  export HF_TOKEN=hf_...                       # never hardcode this
  python scripts/deploy-hf-space-bridge.py --repo karadakash1/praman-sanctions-evaluator
  python scripts/deploy-hf-space-bridge.py --repo ... --dry-run
"""
import argparse
import os
import sys
from pathlib import Path

REQUIRED_PIN = "tokenizers<1"
CODE_FILES = ["app.py", "lib/hf_batch_tokenize.py"]


def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def read_token(explicit=None):
    token = explicit or os.environ.get("HF_TOKEN") or ""
    token = token.strip()
    if not token:
        raise SystemExit(
            "HF_TOKEN is not set.\n"
            "  Colab:  from google.colab import userdata; os.environ['HF_TOKEN'] = userdata.get('HF_TOKEN')\n"
            "  shell:  export HF_TOKEN=hf_...\n"
            "Never paste the token into a notebook cell that gets committed."
        )
    return token


def check_local_files(root: Path):
    """Every file we are about to upload must exist and be non-empty before we start."""
    missing = []
    for rel in CODE_FILES:
        p = root / "scripts" / rel if rel != "app.py" else root / "scripts" / "hf_space_v10_app.py"
        if not p.exists() or p.stat().st_size == 0:
            missing.append(str(p))
    if missing:
        raise SystemExit("missing source files:\n  " + "\n  ".join(missing))
    return {rel: (root / "scripts" / ("hf_space_v10_app.py" if rel == "app.py" else rel)) for rel in CODE_FILES}


def requirements_has_pin(text: str) -> bool:
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if line.replace(" ", "").lower().startswith("tokenizers<1"):
            return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True, help="HF Space repo id, e.g. user/space-name")
    ap.add_argument("--revision", default="main")
    ap.add_argument("--dry-run", action="store_true", help="report what would be uploaded")
    ap.add_argument("--token", default=None, help="prefer HF_TOKEN in the environment")
    args = ap.parse_args()

    root = repo_root()
    files = check_local_files(root)
    token = read_token(args.token)

    from huggingface_hub import HfApi

    api = HfApi(token=token)
    try:
        info = api.repo_info(repo_id=args.repo, repo_type="space", revision=args.revision)
        print(f"space {args.repo} found (last modified {getattr(info, 'last_modified', 'unknown')})")
    except Exception as exc:
        raise SystemExit(f"cannot read space {args.repo}: {exc}\nCheck the repo id and that HF_TOKEN can write to it.")

    # Confirm the pin before uploading: without it the bridge cannot tokenise.
    try:
        req = api.hf_hub_download(repo_id=args.repo, filename="requirements.txt", repo_type="space", revision=args.revision)
        req_text = Path(req).read_text(encoding="utf-8")
        pinned = requirements_has_pin(req_text)
        print(f"requirements.txt: {'pins ' + REQUIRED_PIN if pinned else 'does NOT pin ' + REQUIRED_PIN}")
    except Exception as exc:
        print(f"requirements.txt: not readable ({exc}); upload one that pins {REQUIRED_PIN}", file=sys.stderr)
        pinned = False

    for remote, local in files.items():
        print(f"{'would upload' if args.dry_run else 'uploading'} {local} -> {remote} ({local.stat().st_size} bytes)")
        if not args.dry_run:
            api.upload_file(
                path_or_fileobj=str(local),
                path_in_repo=remote,
                repo_id=args.repo,
                repo_type="space",
                revision=args.revision,
                commit_message=f"serving: tokenize bridge ({remote})",
            )

    if not pinned:
        print(
            f"\nACTION REQUIRED: add `{REQUIRED_PIN}` to the Space requirements.txt and restart it.\n"
            "tokenizers 1.0.0 removed Tokenizer.encode, which the bridge calls.",
            file=sys.stderr,
        )

    print("\nNext:")
    print(f"  node scripts/keepalive-hf-space.mjs --space https://{args.repo.replace('/', '-')}.hf.space")
    print("An intent is ready only when results[0].score is numeric; a 200 with results[0].error is a failure.")
    return 0 if pinned or args.dry_run else 1


if __name__ == "__main__":
    sys.exit(main())
