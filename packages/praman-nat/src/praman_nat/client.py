"""JSON-RPC 2.0 client for the Praman Desk Streamable HTTP MCP endpoint.

Endpoint: POST {base_url}/api/mcp with methods ``tools/list`` and ``tools/call``.
"""

from __future__ import annotations

import itertools
import json
from typing import Any, Optional

import httpx

from .guard import SpendGuard

DEFAULT_BASE_URL = "https://praman-desk-live.vercel.app"


class PramanError(Exception):
    """Base error for transport, protocol, and tool failures."""


class PramanRpcError(PramanError):
    """The server returned a JSON-RPC ``error`` object."""

    def __init__(self, method: str, code: Any, message: str, data: Any = None) -> None:
        self.method = method
        self.code = code
        self.data = data
        super().__init__(f"JSON-RPC error from {method}: [{code}] {message}")


class PramanToolError(PramanError):
    """The tool ran but reported ``isError: true`` (for example, an unknown tool)."""

    def __init__(self, tool: str, payload: Any) -> None:
        self.tool = tool
        self.payload = payload
        super().__init__(f"Praman tool {tool!r} returned an error: {payload}")


def _parse_envelope(response: httpx.Response) -> dict[str, Any]:
    """Read a JSON body or a single-event SSE body from a Streamable HTTP reply."""
    content_type = response.headers.get("content-type", "")
    if "text/event-stream" in content_type:
        data_lines = [
            line[len("data:"):].strip()
            for line in response.text.splitlines()
            if line.startswith("data:")
        ]
        if not data_lines:
            raise PramanError("Praman MCP returned an event stream with no data frame")
        text = data_lines[-1]
    else:
        text = response.text
    try:
        envelope = json.loads(text)
    except json.JSONDecodeError as exc:
        raise PramanError(f"Praman MCP returned non-JSON content: {text[:200]!r}") from exc
    if not isinstance(envelope, dict):
        raise PramanError("Praman MCP returned a JSON value that is not an object")
    return envelope


class PramanMcpClient:
    """Calls Praman Desk MCP tools over JSON-RPC.

    Every ``call_tool`` goes through ``guard`` first. The default guard uses
    the default SpendCaps. A stricter ``SpendGuard`` can be passed in.
    """

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 30,
        guard: Optional[SpendGuard] = None,
        transport: Optional[httpx.BaseTransport] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.endpoint = f"{self.base_url}/api/mcp"
        self.guard = guard if guard is not None else SpendGuard()
        self._http = httpx.Client(
            timeout=timeout,
            transport=transport,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
            },
        )
        self._ids = itertools.count(1)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "PramanMcpClient":
        return self

    def __exit__(self, *exc_info: Any) -> None:
        self.close()

    def _rpc(self, method: str, params: dict[str, Any]) -> Any:
        body = {"jsonrpc": "2.0", "id": next(self._ids), "method": method, "params": params}
        try:
            response = self._http.post(self.endpoint, json=body)
        except httpx.HTTPError as exc:
            raise PramanError(f"Praman MCP request failed: {exc}") from exc
        if response.status_code >= 400:
            raise PramanError(
                f"Praman MCP HTTP {response.status_code} for {method}: {response.text[:200]}"
            )
        envelope = _parse_envelope(response)
        if "error" in envelope:
            error = envelope["error"] or {}
            raise PramanRpcError(
                method,
                error.get("code"),
                str(error.get("message", "unknown error")),
                error.get("data"),
            )
        return envelope.get("result")

    def list_tools(self) -> list[dict[str, Any]]:
        """Return the tool definitions from ``tools/list``."""
        result = self._rpc("tools/list", {})
        tools = (result or {}).get("tools")
        if not isinstance(tools, list):
            raise PramanError("tools/list result has no 'tools' array")
        return tools

    def call_tool(self, name: str, arguments: Optional[dict[str, Any]] = None) -> Any:
        """Call one tool and return its parsed JSON payload.

        Raises SpendCapExceeded or SpendAmountError before any request is sent
        if the call breaks a spend cap.
        """
        args = dict(arguments or {})
        self.guard.check(name, args)
        result = self._rpc("tools/call", {"name": name, "arguments": args}) or {}
        content = result.get("content") or []
        text = content[0].get("text", "") if content and isinstance(content[0], dict) else ""
        try:
            payload: Any = json.loads(text)
        except (TypeError, json.JSONDecodeError):
            payload = text
        if result.get("isError"):
            raise PramanToolError(name, payload)
        return payload
