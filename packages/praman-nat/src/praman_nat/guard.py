"""Client-side spend caps applied before any spend-related Praman tool call.

The caps here are a second line of defence. The Praman server applies its own
ceilings (see src/lib/policy-engine.mjs, SERVER_POLICY) and a caller can never
raise those from the client. Caps set in this module only tighten the limits.
"""

from __future__ import annotations

import math
import re
import threading
from dataclasses import dataclass
from typing import Any, Mapping, Optional

# Argument names that carry a USDC or fiat amount on Praman tools.
AMOUNT_ARGS = (
    "amount",
    "amount_usdc",
    "invoice_amount",
    "po_amount",
    "payout_amount",
    "gross_amount",
    "net_payable",
)

# Tools that move or clear money. They are guarded even when no amount key is
# present, in which case the guard fails closed.
SPEND_TOOLS = frozenset(
    {
        "clear_spend",
        "screen_stablecoin_settlement",
        "verify_spend_authorization",
        "paysheet_consensus_screen",
    }
)

_AMOUNT_TEXT_RE = re.compile(r"^\$?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$")


class SpendGuardError(Exception):
    """Base class for spend guard refusals."""


class SpendCapExceeded(SpendGuardError):
    """A single spend or the cumulative session total would exceed a cap."""


class SpendAmountError(SpendGuardError):
    """The amount is missing, malformed, negative, or not finite."""


@dataclass(frozen=True)
class SpendCaps:
    """Client-side USDC limits. Defaults match the server's default ceilings."""

    max_single_usdc: float = 500.0
    max_session_usdc: float = 5000.0

    def __post_init__(self) -> None:
        for field_name in ("max_single_usdc", "max_session_usdc"):
            value = getattr(self, field_name)
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                raise ValueError(f"{field_name} must be a number")
            if not math.isfinite(value) or value <= 0:
                raise ValueError(f"{field_name} must be a finite number greater than 0")


def _parse_amount(key: str, value: Any) -> float:
    if isinstance(value, bool):
        raise SpendAmountError(f"{key} must be a number, got a boolean")
    if isinstance(value, (int, float)):
        number = float(value)
    elif isinstance(value, str):
        text = value.strip()
        if not _AMOUNT_TEXT_RE.match(text):
            raise SpendAmountError(f"{key} is not a plain decimal amount: {value!r}")
        number = float(text.lstrip("$").replace(",", ""))
    else:
        raise SpendAmountError(f"{key} must be a number, got {type(value).__name__}")
    if not math.isfinite(number) or number < 0:
        raise SpendAmountError(f"{key} must be a finite, non-negative amount")
    return number


class SpendGuard:
    """Enforces per-spend and cumulative session caps.

    Each call to ``check`` adds the amount to the session total before the
    request is sent, so a failed request still counts. This is deliberate:
    the guard fails closed. There is no reset method, so a session total cannot
    be cleared from inside the agent.
    """

    def __init__(self, caps: Optional[SpendCaps] = None) -> None:
        self.caps = caps or SpendCaps()
        self._session_total = 0.0
        self._lock = threading.Lock()

    @property
    def session_total_usdc(self) -> float:
        with self._lock:
            return self._session_total

    def _candidate_amounts(self, tool: str, arguments: Mapping[str, Any]) -> list[float]:
        amounts = [
            _parse_amount(key, arguments[key])
            for key in AMOUNT_ARGS
            if arguments.get(key) is not None
        ]
        if tool == "clear_spend" and all(
            arguments.get(k) is not None for k in ("billed_qty", "unit_price")
        ):
            # clear_spend has no single amount argument. The invoice total is
            # billed_qty * unit_price plus tax, so that is what the cap checks.
            billed = _parse_amount("billed_qty", arguments["billed_qty"])
            unit = _parse_amount("unit_price", arguments["unit_price"])
            tax = arguments.get("tax_rate_pct") or 0
            tax_pct = _parse_amount("tax_rate_pct", tax)
            amounts.append(billed * unit * (1 + tax_pct / 100.0))
        return amounts

    def check(self, tool: str, arguments: Mapping[str, Any]) -> Optional[float]:
        """Raise if the call breaches a cap. Otherwise reserve the amount.

        Returns the amount that was checked, or None for tools with no spend.
        """
        amounts = self._candidate_amounts(tool, arguments)
        if not amounts:
            if tool in SPEND_TOOLS:
                raise SpendAmountError(
                    f"{tool} is a spend tool but no amount could be determined; refusing to call"
                )
            return None

        # The largest candidate is used, so a tool with two amount fields is
        # checked against the bigger one.
        amount = max(amounts)
        if amount > self.caps.max_single_usdc:
            raise SpendCapExceeded(
                f"{tool} amount {amount:.2f} USDC exceeds the single-spend cap "
                f"of {self.caps.max_single_usdc:.2f} USDC"
            )
        with self._lock:
            projected = self._session_total + amount
            if projected > self.caps.max_session_usdc:
                raise SpendCapExceeded(
                    f"{tool} would bring the session total to {projected:.2f} USDC, "
                    f"above the cumulative cap of {self.caps.max_session_usdc:.2f} USDC"
                )
            self._session_total = projected
        return amount
