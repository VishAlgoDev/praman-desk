"""Praman Desk MCP client, spend caps, and pre-action checks for agents."""

from .check import KNOWN_POSITIVE_SANCTIONS_NAME, praman_check
from .client import (
    DEFAULT_BASE_URL,
    PramanError,
    PramanMcpClient,
    PramanRpcError,
    PramanToolError,
)
from .guard import SpendAmountError, SpendCaps, SpendCapExceeded, SpendGuard, SpendGuardError

__version__ = "0.1.0"

__all__ = [
    "DEFAULT_BASE_URL",
    "KNOWN_POSITIVE_SANCTIONS_NAME",
    "PramanError",
    "PramanMcpClient",
    "PramanRpcError",
    "PramanToolError",
    "SpendAmountError",
    "SpendCapExceeded",
    "SpendCaps",
    "SpendGuard",
    "SpendGuardError",
    "praman_check",
]
