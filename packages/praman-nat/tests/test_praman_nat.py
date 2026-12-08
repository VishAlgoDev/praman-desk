"""Tests for praman-nat.

Run with either:
    python -m unittest discover -s packages/praman-nat/tests
    python packages/praman-nat/tests/test_praman_nat.py

Offline tests use httpx.MockTransport and a fake sanctions client. The live test
calls https://praman-desk-live.vercel.app/api/mcp and is skipped when the network is
unavailable.
"""

import json
import sys
import unittest
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from praman_nat import (  # noqa: E402
    PramanError,
    PramanMcpClient,
    PramanRpcError,
    PramanToolError,
    SpendAmountError,
    SpendCapExceeded,
    SpendCaps,
    SpendGuard,
    praman_check,
)
from praman_nat import nat_plugin  # noqa: E402


def _rpc_result(payload):
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {"content": [{"type": "text", "text": json.dumps(payload)}]},
    }


class FakeSanctionsClient:
    def __init__(self, reply=None, error=None):
        self.reply = reply
        self.error = error
        self.calls = []

    def call_tool(self, name, arguments=None):
        self.calls.append((name, arguments))
        if self.error is not None:
            raise self.error
        return self.reply


class SpendCapTests(unittest.TestCase):
    def test_single_cap_allows_exact_limit_and_rejects_above(self):
        guard = SpendGuard(SpendCaps(max_single_usdc=500, max_session_usdc=5000))
        self.assertEqual(guard.check("screen_stablecoin_settlement", {"amount_usdc": 500}), 500.0)
        with self.assertRaises(SpendCapExceeded):
            guard.check("screen_stablecoin_settlement", {"amount_usdc": 500.01})

    def test_cumulative_cap_counts_each_accepted_spend(self):
        guard = SpendGuard(SpendCaps(max_single_usdc=500, max_session_usdc=1200))
        guard.check("clear_spend", {"amount": 500})
        guard.check("clear_spend", {"amount": 500})
        with self.assertRaises(SpendCapExceeded):
            guard.check("clear_spend", {"amount": 500})
        self.assertEqual(guard.session_total_usdc, 1000.0)

    def test_clear_spend_uses_invoice_total_with_tax(self):
        guard = SpendGuard()
        # 1000 units x 0.60 with 8% tax = 648, above the 500 single cap.
        with self.assertRaises(SpendCapExceeded):
            guard.check("clear_spend", {"billed_qty": 1000, "unit_price": 0.6, "tax_rate_pct": 8})

    def test_string_amounts_are_parsed_with_thousands_separators(self):
        guard = SpendGuard()
        with self.assertRaises(SpendCapExceeded):
            guard.check("paysheet_consensus_screen", {"amount_usdc": "$1,000.00"})

    def test_ambiguous_european_amount_is_refused(self):
        guard = SpendGuard()
        with self.assertRaises(SpendAmountError):
            guard.check("paysheet_consensus_screen", {"amount_usdc": "1.000,00"})

    def test_spend_tool_without_any_amount_fails_closed(self):
        guard = SpendGuard()
        with self.assertRaises(SpendAmountError):
            guard.check("clear_spend", {"vendor": "Acme"})

    def test_negative_or_non_finite_amount_is_refused(self):
        guard = SpendGuard()
        with self.assertRaises(SpendAmountError):
            guard.check("screen_stablecoin_settlement", {"amount_usdc": -5})
        with self.assertRaises(SpendAmountError):
            guard.check("screen_stablecoin_settlement", {"amount_usdc": float("nan")})

    def test_non_spend_tool_is_not_counted(self):
        guard = SpendGuard()
        self.assertIsNone(guard.check("lookup_cve_cvss", {"cve_id": "CVE-2024-3094"}))
        self.assertEqual(guard.session_total_usdc, 0.0)

    def test_invalid_caps_are_rejected(self):
        with self.assertRaises(ValueError):
            SpendCaps(max_single_usdc=0)
        with self.assertRaises(ValueError):
            SpendCaps(max_session_usdc=float("inf"))

    def test_client_refuses_over_cap_before_sending_request(self):
        requests = []

        def handler(request):
            requests.append(request)
            return httpx.Response(200, json=_rpc_result({"ok": True}))

        client = PramanMcpClient(
            guard=SpendGuard(SpendCaps(max_single_usdc=100)),
            transport=httpx.MockTransport(handler),
        )
        with self.assertRaises(SpendCapExceeded):
            client.call_tool("screen_stablecoin_settlement", {"amount_usdc": 250})
        self.assertEqual(requests, [])


class ClientProtocolTests(unittest.TestCase):
    def test_jsonrpc_error_is_raised_with_code(self):
        def handler(request):
            return httpx.Response(
                200,
                json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32601, "message": "Method not found"}},
            )

        client = PramanMcpClient(transport=httpx.MockTransport(handler))
        with self.assertRaises(PramanRpcError) as ctx:
            client.list_tools()
        self.assertEqual(ctx.exception.code, -32601)

    def test_tool_payload_is_parsed_from_content_text(self):
        def handler(request):
            body = json.loads(request.content)
            self.assertEqual(body["method"], "tools/call")
            self.assertEqual(body["params"]["name"], "lookup_cve_cvss")
            return httpx.Response(200, json=_rpc_result({"cve_id": "CVE-2024-3094", "cvss": 10.0}))

        client = PramanMcpClient(transport=httpx.MockTransport(handler))
        self.assertEqual(client.call_tool("lookup_cve_cvss", {"cve_id": "CVE-2024-3094"})["cvss"], 10.0)

    def test_tool_is_error_raises_tool_error(self):
        def handler(request):
            return httpx.Response(
                200,
                json={"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": "Unknown tool: x"}], "isError": True}},
            )

        client = PramanMcpClient(transport=httpx.MockTransport(handler))
        with self.assertRaises(PramanToolError):
            client.call_tool("no_such_tool", {})

    def test_http_failure_raises_praman_error(self):
        def handler(request):
            return httpx.Response(503, text="unavailable")

        client = PramanMcpClient(transport=httpx.MockTransport(handler))
        with self.assertRaises(PramanError):
            client.list_tools()


class NumberFidelityTests(unittest.TestCase):
    def test_numbers_in_record_pass(self):
        answer = {"summary": "Invoice total is $100,000.00 with 80% conforming", "total": 100000.0}
        expected = {"total": "$100,000.00", "conforming_pct": 80}
        result = praman_check(answer, expected, run_sanctions_control=False)
        self.assertTrue(result["ok"], result["issues"])

    def test_number_missing_from_record_is_flagged(self):
        answer = {"summary": "Refund of $20,500 to the buyer"}
        expected = {"refund": "$20,000.00"}
        result = praman_check(answer, expected, run_sanctions_control=False)
        codes = [issue["code"] for issue in result["issues"]]
        self.assertEqual(codes, ["UNSUPPORTED_NUMBER"])
        self.assertEqual(result["issues"][0]["path"], "$.summary")

    def test_fraction_and_percent_are_equivalent(self):
        self.assertTrue(praman_check("conforming 0.8", {"pct": 80}, run_sanctions_control=False)["ok"])
        self.assertTrue(praman_check("conforming 80%", {"pct": 0.8}, run_sanctions_control=False)["ok"])

    def test_identifiers_and_dates_are_not_treated_as_numbers(self):
        result = praman_check(
            "Settled 2026-11-24 under PO-ALI-9021, CVE-2024-3094 pending",
            {},
            run_sanctions_control=False,
        )
        self.assertTrue(result["ok"], result["issues"])
        self.assertEqual(result["numbers_checked"], 0)

    def test_empty_and_placeholder_fields_are_flagged(self):
        answer = {"vendor": "", "lei": None, "notes": [], "status": "null", "meta": {}}
        codes = sorted(i["code"] for i in praman_check(answer, run_sanctions_control=False)["issues"])
        self.assertEqual(codes, ["EMPTY_FIELD", "EMPTY_FIELD", "EMPTY_FIELD", "EMPTY_FIELD", "PLACEHOLDER_VALUE"])

    def test_numbers_without_record_fail_closed(self):
        result = praman_check({"total": 5}, None, run_sanctions_control=False)
        self.assertFalse(result["ok"])
        self.assertEqual(result["issues"][0]["code"], "UNVERIFIABLE_NUMBERS")

    def test_plain_text_without_numbers_passes(self):
        self.assertTrue(praman_check("Vendor is clear.", None, run_sanctions_control=False)["ok"])


class SanctionsControlTests(unittest.TestCase):
    def test_known_positive_flagged_keeps_answer_ok(self):
        fake = FakeSanctionsClient(reply={"verdict": "SANCTIONED"})
        result = praman_check("Vendor is clear.", None, client=fake)
        self.assertTrue(result["ok"], result["issues"])
        self.assertEqual(fake.calls, [("screen_sanctions", {"name": "Rosoboronexport"})])

    def test_clear_verdict_for_known_positive_fails_closed(self):
        fake = FakeSanctionsClient(reply={"verdict": "CLEAR"})
        result = praman_check("Vendor is clear.", None, client=fake)
        self.assertFalse(result["ok"])
        self.assertEqual(result["issues"][0]["code"], "SANCTIONS_SOURCE_UNHEALTHY")
        self.assertFalse(result["sanctions_control"]["healthy"])

    def test_transport_error_fails_closed(self):
        fake = FakeSanctionsClient(error=PramanError("network down"))
        result = praman_check("Vendor is clear.", None, client=fake)
        self.assertFalse(result["ok"])
        self.assertIn("network down", result["sanctions_control"]["detail"])


class PluginSurfaceTests(unittest.TestCase):
    def test_exposed_tools_exclude_key_transfer_and_signing(self):
        banned = ("sign", "transfer", "withdraw", "deposit", "key", "wallet")
        for group_name, mcp_name in nat_plugin.EXPOSED_TOOLS.items():
            for word in banned:
                self.assertNotIn(word, group_name.lower())
                self.assertNotIn(word, mcp_name.lower())

    def test_exposed_tools_match_praman_tool_names(self):
        self.assertEqual(
            set(nat_plugin.EXPOSED_TOOLS.values()),
            {"screen_sanctions", "verify_counterparty", "reconcile_invoice", "clear_spend", "lookup_cve_cvss"},
        )


class LiveIntegrationTests(unittest.TestCase):
    def test_live_tools_list(self):
        client = PramanMcpClient(timeout=15)
        try:
            tools = client.list_tools()
        except (PramanError, OSError) as exc:
            self.skipTest(f"Praman endpoint unavailable: {exc}")
        finally:
            client.close()
        names = {tool["name"] for tool in tools}
        self.assertGreater(len(tools), 0)
        self.assertIn("screen_sanctions", names)
        self.assertIn("clear_spend", names)


if __name__ == "__main__":
    unittest.main(verbosity=2)
