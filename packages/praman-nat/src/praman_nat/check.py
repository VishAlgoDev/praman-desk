"""Deterministic pre-action validator for agent answers.

``praman_check`` runs before an agent acts on an answer. It checks three things:

1. Empty fields: None, blank strings, empty lists and objects, and literal
   placeholders such as "null" or "nan".
2. Number fidelity: every number in the answer must appear in the
   authoritative record (``expected``) after currency and percent normalization.
3. Sanctions source health: the OFAC screen must flag a known-positive name.
   If it does not, the sanctions source is treated as unhealthy and the check
   fails closed.

No language model is involved. The same input always gives the same result.
"""

from __future__ import annotations

import math
import re
from typing import Any, Optional

from .client import PramanMcpClient

# A name on the OFAC SDN list. The screen must return verdict SANCTIONED for it.
KNOWN_POSITIVE_SANCTIONS_NAME = "Rosoboronexport"

_PLACEHOLDERS = frozenset({"null", "undefined", "nan", "none"})
_DATE_RE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_NUMBER_RE = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?")


def _strip_identifiers(text: str) -> str:
    """Remove dates and tokens that mix letters and digits (IDs, hashes, CVE numbers)."""
    text = _DATE_RE.sub(" ", text)
    kept = [
        token
        for token in text.split()
        if not (any(c.isalpha() for c in token) and any(c.isdigit() for c in token))
    ]
    return " ".join(kept)


def extract_numbers(text: str) -> list[float]:
    """Return the decimal numbers in free text. Thousands separators are removed and signs are ignored."""
    numbers: list[float] = []
    for match in _NUMBER_RE.finditer(_strip_identifiers(text)):
        raw = match.group(0).rstrip(",").replace(",", "")
        numbers.append(float(raw))
    return numbers


def _authoritative_numbers(node: Any, out: list[float]) -> None:
    if isinstance(node, bool) or node is None:
        return
    if isinstance(node, (int, float)):
        if math.isfinite(node):
            out.append(float(node))
    elif isinstance(node, str):
        out.extend(extract_numbers(node))
    elif isinstance(node, dict):
        for value in node.values():
            _authoritative_numbers(value, out)
    elif isinstance(node, (list, tuple)):
        for value in node:
            _authoritative_numbers(value, out)


def _is_supported(value: float, record: list[float]) -> bool:
    """A value is supported when it equals a record number, or the same number as a percent or fraction."""
    for expected in record:
        for candidate in (expected, expected / 100.0, expected * 100.0):
            if math.isclose(abs(value), abs(candidate), rel_tol=1e-9, abs_tol=1e-9):
                return True
    return False


def _inspect(node: Any, path: str, issues: list[dict], numbers: list[tuple[str, float]]) -> None:
    if node is None:
        issues.append({"code": "EMPTY_FIELD", "path": path, "detail": "value is None"})
    elif isinstance(node, bool):
        return
    elif isinstance(node, str):
        stripped = node.strip()
        if not stripped:
            issues.append({"code": "EMPTY_FIELD", "path": path, "detail": "value is blank"})
        elif stripped.lower() in _PLACEHOLDERS:
            issues.append({"code": "PLACEHOLDER_VALUE", "path": path, "detail": f"value is {stripped!r}"})
        else:
            numbers.extend((path, n) for n in extract_numbers(node))
    elif isinstance(node, (int, float)):
        if not math.isfinite(node):
            issues.append({"code": "NON_FINITE_NUMBER", "path": path, "detail": str(node)})
        else:
            numbers.append((path, float(node)))
    elif isinstance(node, dict):
        if not node:
            issues.append({"code": "EMPTY_FIELD", "path": path, "detail": "object is empty"})
        for key, value in node.items():
            _inspect(value, f"{path}.{key}", issues, numbers)
    elif isinstance(node, (list, tuple)):
        if not node:
            issues.append({"code": "EMPTY_FIELD", "path": path, "detail": "list is empty"})
        for index, value in enumerate(node):
            _inspect(value, f"{path}[{index}]", issues, numbers)
    else:
        issues.append({"code": "UNSUPPORTED_TYPE", "path": path, "detail": type(node).__name__})


def _sanctions_control(client: PramanMcpClient) -> dict[str, Any]:
    try:
        result = client.call_tool("screen_sanctions", {"name": KNOWN_POSITIVE_SANCTIONS_NAME})
    except Exception as exc:  # fail closed on any transport, protocol, or tool error
        return {
            "healthy": False,
            "name": KNOWN_POSITIVE_SANCTIONS_NAME,
            "verdict": None,
            "detail": f"{type(exc).__name__}: {exc}",
        }
    verdict = result.get("verdict") if isinstance(result, dict) else None
    healthy = verdict == "SANCTIONED"
    return {
        "healthy": healthy,
        "name": KNOWN_POSITIVE_SANCTIONS_NAME,
        "verdict": verdict,
        "detail": "known-positive flagged" if healthy else f"expected SANCTIONED, got {verdict!r}",
    }


def praman_check(
    answer: Any,
    expected: Optional[Any] = None,
    *,
    client: Optional[PramanMcpClient] = None,
    run_sanctions_control: bool = True,
) -> dict[str, Any]:
    """Validate an answer before acting on it.

    Args:
        answer: The answer to check, as a dict of fields or as plain text.
        expected: The authoritative record the answer should match, usually the
            raw tool output. Numbers in ``answer`` must appear in it.
        client: Client used for the sanctions control. A default client is
            created when this is None.
        run_sanctions_control: Set to False to skip the network control. The
            result is then not a clearance.

    Returns:
        A dict with ``ok`` (bool), ``issues`` (list of code, path, detail),
        ``numbers_checked`` (int), and ``sanctions_control`` (dict or None).
    """
    issues: list[dict] = []
    numbers: list[tuple[str, float]] = []
    _inspect(answer, "$", issues, numbers)

    if numbers:
        if expected is None:
            issues.append(
                {
                    "code": "UNVERIFIABLE_NUMBERS",
                    "path": "$",
                    "detail": f"{len(numbers)} number(s) in the answer but no authoritative record was supplied",
                }
            )
        else:
            record: list[float] = []
            _authoritative_numbers(expected, record)
            for path, value in numbers:
                if not _is_supported(value, record):
                    issues.append(
                        {
                            "code": "UNSUPPORTED_NUMBER",
                            "path": path,
                            "detail": f"{value:g} does not appear in the authoritative record",
                        }
                    )

    control: Optional[dict[str, Any]] = None
    if run_sanctions_control:
        owns_client = client is None
        active = client if client is not None else PramanMcpClient()
        try:
            control = _sanctions_control(active)
        finally:
            if owns_client:
                active.close()
        if not control["healthy"]:
            issues.append(
                {
                    "code": "SANCTIONS_SOURCE_UNHEALTHY",
                    "path": "$.sanctions_control",
                    "detail": control["detail"],
                }
            )

    return {
        "ok": not issues,
        "issues": issues,
        "numbers_checked": len(numbers),
        "sanctions_control": control,
    }
