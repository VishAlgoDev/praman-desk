"""Bridge the text a caller sends to the tokens the evaluator executor requires.

The executor behind /{intent} scores pre-tokenised items only: a batch item carrying
"prompt" or "text" reaches the wasm runtime with no tokens and returns
"score called with no tokens - the text was not tokenised". Callers that send prose
therefore see a failure even though the adapter works.

Usage from the Space app:

    from lib.hf_batch_tokenize import tokenize_batch_body, load_tokenizer
    tokenizer = load_tokenizer("/tmp/v10_minicheck/baseline/foundation/tokenizer.json")
    body = tokenize_batch_body(raw_body, tokenizer)

The function is deliberately total: if the body is not JSON, has no batch, or the
tokenizer is unavailable, the original bytes are returned unchanged so the previous
behaviour is preserved.
"""
import json

MAX_TOKENS = 512
TEXT_KEYS = ("prompt", "text", "question", "input", "content")


def load_tokenizer(path):
    """Load a tokenizer.json, or return None when the dependency is unavailable."""
    try:
        from tokenizers import Tokenizer
    except Exception:
        return None
    try:
        return Tokenizer.from_file(path)
    except Exception:
        return None


def tokenize_text(tokenizer, text, max_tokens=MAX_TOKENS):
    """Return token ids for one string, truncated to max_tokens."""
    if tokenizer is None or not isinstance(text, str) or not text.strip():
        return None
    try:
        encoded = tokenizer.encode(text)
        ids = list(encoded.ids)[:max_tokens]
    except Exception:
        return None
    return ids or None


def tokenize_batch_body(raw_body, tokenizer, max_tokens=MAX_TOKENS):
    """Return body bytes with text items converted to {"tokens": [...]} items."""
    if tokenizer is None:
        return raw_body
    try:
        payload = json.loads(raw_body)
    except Exception:
        return raw_body
    if not isinstance(payload, dict) or not isinstance(payload.get("batch"), list):
        return raw_body

    changed = False
    batch = []
    for item in payload["batch"]:
        if not isinstance(item, dict) or item.get("tokens"):
            batch.append(item)
            continue
        text = next((item[k] for k in TEXT_KEYS if isinstance(item.get(k), str)), None)
        ids = tokenize_text(tokenizer, text, max_tokens)
        if ids is None:
            batch.append(item)
            continue
        carried = {k: v for k, v in item.items() if k not in TEXT_KEYS and k != "tokens"}
        carried["tokens"] = ids
        batch.append(carried)
        changed = True

    if not changed:
        return raw_body
    payload["batch"] = batch
    return json.dumps(payload).encode()
