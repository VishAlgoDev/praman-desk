# MCP evidence capture

All three Part 2 tracks need proof that a real mission ran through the protocol, not
that a local endpoint answered. This is the checklist to run the moment the four
specialist miners are registered.

## Preconditions

- [ ] the four manifests in `manifests/` are registered and the registration ids are recorded
- [ ] `npm run probe:manifests` reports 23/23 against production
- [ ] the evaluator Space answers `/health` 200 with `stage: ready`
  (`node scripts/keepalive-hf-space.mjs`)
- [ ] the MCP client reports its own name and version in the request headers

## Per mission

Run one capture per intent, so the evidence names the intent it exercised:

```
node scripts/capture-mcp-evidence.mjs \
  --url https://praman-desk-live.vercel.app/api/miner/po-verify \
  --question "PO-4471 from Beckhoff Automation lists 200 units at 12.50 each, subtotal 2500.00, tax 200.00, shipping 50.00, grand total 2750.00." \
  --client "praman-desk-mcp/1.0.0" \
  --label po-verify
```

The script writes `evidence/mcp/<timestamp>-<label>.json` and prints a checklist.
It records only what crossed the wire and leaves a missing field missing.

Required items, all of which must be PASS before submitting:

| item | what proves it |
|---|---|
| mission request captured | method, URL and headers in the evidence file |
| mission response captured | status and body |
| response is a verdict, not an error | HTTP 200 and a `verdict`/`answer` field |
| client name and version | `client.name` and `client.version` |
| network or chain id | `network.key` and `network.value` from the response |
| accounting | `accounting.key` and `accounting.value` — a fee, not an order amount |
| confidence or score | `confidence` or `score` |

## What a miner endpoint cannot prove

A call to `/api/miner/...` answers with verdict, confidence and reason, and nothing
else. Measured on 2026-12-18 against production: 5 of 7 items pass, and **network and
accounting stay MISSING**. Those two only exist when the call goes through a
registered miner and settles, so the evidence must come from the protocol call, not
from the miner route.

Do not fill them in by hand. An evidence file with a hand-written chain id is worth
less than one that says MISSING, because the missing field tells you the mission did
not settle.

## Pitfalls

- **Cached answers.** A second identical call may be served from cache. Use a fresh
  question per capture, and keep the timestamp.
- **Cold Space.** A 503 with `Retry-After` is a booting Space, not a failed adapter.
  Wait and re-run; the keepalive workflow does this every 30 minutes.
- **Wrong adapter key.** The Space uses `PURCHASE_ORDER_VERIFY`; the miner route uses
  `PURCHASE_ORDER_VERIFY_GENERAL`. Dropping the suffix is not a typo.
- **Tokenless text.** If a batch item carries `prompt` instead of `tokens` and the
  Space has not been redeployed with `scripts/lib/hf_batch_tokenize.py`, the response
  is `score called with no tokens`. That is a serving defect, not an adapter failure.
