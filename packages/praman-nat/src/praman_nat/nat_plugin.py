"""NeMo Agent Toolkit registration for Praman Desk tools.

Registers one function group, ``praman``. Its functions are exposed to agents as
``praman__<name>``. The group is loaded through the ``nat.plugins`` entry point
declared in pyproject.toml. Without nvidia-nat installed, this module still
imports and NAT_AVAILABLE is False.
"""

from __future__ import annotations

import asyncio
from typing import Any

from .check import praman_check
from .client import DEFAULT_BASE_URL, PramanMcpClient
from .guard import SpendCaps, SpendGuard

# Only these Praman MCP tools are exposed to agents. Keys, transfers, and
# signing are not exposed. Token supply is not in the live tools/list, so it is
# not registered.
EXPOSED_TOOLS: dict[str, str] = {
    "sanctions_screen": "screen_sanctions",
    "vendor_verify": "verify_counterparty",
    "invoice_reconcile": "reconcile_invoice",
    "clear_spend": "clear_spend",
    "cve_lookup": "lookup_cve_cvss",
}

_DESCRIPTIONS: dict[str, str] = {
    "sanctions_screen": (
        "Screen a name against the OFAC SDN list. Input: {\"name\": str, \"threshold\": float (optional)}."
    ),
    "vendor_verify": (
        "Verify counterparty identity and LEI via GLEIF. Input: {\"vendor\": str, \"vat_number\": str (optional), \"lei\": str (optional)}."
    ),
    "invoice_reconcile": (
        "Three-way invoice reconciliation. Input: {\"invoice_id\", \"po_number\", \"billed_qty\", \"accepted_qty\", \"unit_price\", \"tax_rate_pct\" (optional), \"currency\" (optional)}."
    ),
    "clear_spend": (
        "Pre-payment spend clearance gate. Subject to SpendCaps. Input requires vendor, invoice_id, po_number, billed_qty, accepted_qty, unit_price, approval_cap."
    ),
    "cve_lookup": (
        "Look up a CVE's CVSS score and severity. Input: {\"cve_id\": str}."
    ),
}


try:
    from pydantic import Field
    from nat.plugin_api import (
        Builder,
        FunctionGroup,
        FunctionGroupBaseConfig,
        register_function_group,
    )
except ImportError:  # nvidia-nat is not installed; the core client still works.
    NAT_AVAILABLE = False
else:
    NAT_AVAILABLE = True

    class PramanGroupConfig(FunctionGroupBaseConfig, name="praman"):
        """Configuration for the Praman Desk function group."""

        base_url: str = Field(
            default=DEFAULT_BASE_URL,
            description="Praman Desk base URL. The MCP endpoint is {base_url}/api/mcp.",
        )
        timeout: float = Field(default=30.0, gt=0, description="HTTP timeout in seconds.")
        max_single_usdc: float = Field(
            default=500.0, gt=0, description="Client-side cap for one spend, in USDC. Can only tighten the server ceiling."
        )
        max_session_usdc: float = Field(
            default=5000.0, gt=0, description="Client-side cumulative cap for this group instance, in USDC."
        )

    @register_function_group(config_type=PramanGroupConfig)
    async def praman_tools(config: PramanGroupConfig, _builder: Builder):
        caps = SpendCaps(max_single_usdc=config.max_single_usdc, max_session_usdc=config.max_session_usdc)
        client = PramanMcpClient(
            base_url=config.base_url,
            timeout=config.timeout,
            guard=SpendGuard(caps),
        )
        group = FunctionGroup(config=config, instance_name="praman")

        def _make_tool(mcp_name: str):
            async def _tool(arguments: dict[str, Any]) -> Any:
                return await asyncio.to_thread(client.call_tool, mcp_name, arguments)

            return _tool

        for group_name, mcp_name in EXPOSED_TOOLS.items():
            group.add_function(
                name=group_name,
                fn=_make_tool(mcp_name),
                description=_DESCRIPTIONS[group_name],
            )

        async def _check(payload: dict[str, Any]) -> dict[str, Any]:
            return await asyncio.to_thread(
                praman_check,
                payload.get("answer"),
                payload.get("expected"),
                client=client,
            )

        group.add_function(
            name="check",
            fn=_check,
            description=(
                "Deterministic pre-action validator. Input: {\"answer\": dict or str, \"expected\": dict (optional, the authoritative tool output)}. "
                "Flags empty fields, numbers not in the record, and an unhealthy OFAC source."
            ),
        )

        try:
            yield group
        finally:
            client.close()
