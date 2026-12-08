# praman-nat

Praman Desk MCP tools as an NVIDIA NeMo Agent Toolkit (NAT) function group, with
hard client-side spend caps.

The package has two layers:

- **Core client** (`httpx` only): `PramanMcpClient` calls the Praman Desk
  Streamable HTTP MCP endpoint (`POST https://praman-desk-live.vercel.app/api/mcp`,
  JSON-RPC 2.0, methods `tools/list` and `tools/call`).
- **NAT plugin** (optional, `nvidia-nat`): registers a `praman` function group
  that wraps the tools for NAT agents.

## Install

```bash
# Core client and caps only
pip install ./packages/praman-nat

# With NeMo Agent Toolkit registration (needs Python 3.11 to 3.13 for nvidia-nat)
pip install ./packages/praman-nat[nat]
```

From a checkout, use `pip install -e packages/praman-nat[nat]`.

## Usage

Call a tool directly:

```python
from praman_nat import PramanMcpClient

with PramanMcpClient() as client:
    tools = client.list_tools()
    print(len(tools))                                   # 29 at the time of writing
    print(client.call_tool("screen_sanctions", {"name": "Rosoboronexport"})["verdict"])
```

Check an answer before acting on it:

```python
from praman_nat import praman_check

record = {"total": "$100,000.00", "conforming_pct": 80}  # raw tool output
answer = {"summary": "Pay $100,000.00 with 80% conforming goods", "vendor": "Acme"}
result = praman_check(answer, expected=record)
if not result["ok"]:
    print(result["issues"])
```

`praman_check` also runs a known-positive OFAC control on each call. It screens
"Rosoboronexport", which must return `verdict: SANCTIONED`. If it does not, the
check fails closed with `SANCTIONS_SOURCE_UNHEALTHY`. Pass
`run_sanctions_control=False` only for offline tests. That result is not a
clearance.

## Spend caps

`SpendCaps` defaults: **$500 USDC per spend** and **$5,000 USDC cumulative per
session**. `SpendGuard` checks these before any request is sent. Tools that hold
amounts are guarded:

- `clear_spend`: the invoice total, `billed_qty * unit_price * (1 + tax_rate_pct / 100)`.
  `invoice_amount` and `po_amount` also count, and the largest value is used.
- `screen_stablecoin_settlement` (`amount_usdc`), `verify_spend_authorization`
  (`amount`), `paysheet_consensus_screen` (`amount_usdc`).
- Any tool that receives `amount`, `amount_usdc`, `invoice_amount`, `po_amount`,
  `payout_amount`, `gross_amount`, or `net_payable`.

Rules:

- A spend tool with no determinable amount is refused (`SpendAmountError`).
- Amounts that are negative, non-finite, or ambiguous are refused. Strings must
  be plain decimals such as `"1,000.00"`. `"1.000,00"` is refused.
- A request that fails after the cap check still counts toward the session
  total. The guard fails closed.
- There is no reset method. Each `PramanMcpClient` has its own guard.

```python
from praman_nat import PramanMcpClient, SpendCaps, SpendGuard

client = PramanMcpClient(guard=SpendGuard(SpendCaps(max_single_usdc=100, max_session_usdc=1000)))
```

The caps here can only tighten limits. The server applies its own ceilings
(`src/lib/policy-engine.mjs`, `SERVER_POLICY`): 500 USDC single agent cap, 5,000
USDC default dual-approval cap, and a 250,000 USDC absolute dual-approval
ceiling. A caller cannot raise those from the client.

## What is deliberately excluded

- No tool that holds keys, deposits, withdraws, transfers, or signs. The NAT
  group exposes only the five tools below and `check`.
- No token-supply tool. `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` is implemented in
  `src/universal-intents.mjs` but is not in the live `tools/list`, so it is not
  registered.
- No `verify_spend_authorization`, `screen_stablecoin_settlement`, or other spend
  tools in the NAT group. The client still guards them when called directly.

## NAT registration

The NAT group is `praman`. The tools are exposed as:

| NAT function | Praman MCP tool |
| --- | --- |
| `praman__sanctions_screen` | `screen_sanctions` |
| `praman__vendor_verify` | `verify_counterparty` |
| `praman__invoice_reconcile` | `reconcile_invoice` |
| `praman__clear_spend` | `clear_spend` (spend-capped) |
| `praman__cve_lookup` | `lookup_cve_cvss` |
| `praman__check` | local `praman_check` |

The plugin is registered through the `nat.plugins` entry point
(`praman_nat = "praman_nat.nat_plugin"`). NAT's docs say new third-party
packages should use that group, and that function groups suit multi-tool
providers. See
[Third-Party Plugin Packages](https://docs.nvidia.com/nemo/agent-toolkit/latest/extend/third-party-plugins.html)
and
[Function Groups](https://docs.nvidia.com/nemo/agent-toolkit/latest/build-workflows/functions-and-function-groups/function-groups.html).

NAT workflow YAML:

```yaml
function_groups:
  praman:
    _type: praman
    base_url: https://praman-desk-live.vercel.app
    timeout: 30
    max_single_usdc: 500
    max_session_usdc: 5000

workflow:
  _type: react_agent
  tool_names: [praman]
  llm_name: my_llm   # define your own llms: entry
```

To stop an agent from calling `clear_spend`, add `exclude: [clear_spend]` under
the group. Excluded functions stay reachable from Python but are not offered to
the agent.

## Tests

```bash
python packages/praman-nat/tests/test_praman_nat.py
# or
python -m unittest discover -s packages/praman-nat/tests
```

The 27 tests cover caps (single and cumulative), the number-fidelity and
empty-field logic, the sanctions control with a fake client, JSON-RPC error
handling over `httpx.MockTransport`, and one live `tools/list` call. The live
call is skipped when the endpoint is unreachable.
