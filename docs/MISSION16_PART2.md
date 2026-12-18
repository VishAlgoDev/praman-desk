# Mission 16 — Business & Commerce, Season II Part 2

Working notes and evidence for the Telegraph Season II Part 2 contribution
window (17 December 2026 – 1 January 2027, 23:59 UTC). Mission issue:
[telegraphprotocol/bounties#266](https://github.com/telegraphprotocol/bounties/issues/266).

## Where this repository stands

Praman Desk runs bonded miner #6314 on the Telegraph devnode. The canonical
catalogue (`bounties/docs/INTENTS.md`, 136 intents) was diffed against the 96
intents declared in `miner.yaml`:

- **18 of the 25 intents** in Mission 16's published outcome tables are already
  served: corporate registry, vendor verify, B2B identity, sanctions screening,
  web and news search, content extraction, ship rate/ETA, contract obligation
  audit, delivery window, shipment delay risk, PO verify, invoice reconcile,
  document authenticity, research synthesis, macro indicators, regulatory
  filings and SLA compliance.
- **All 12 deterministic and hybrid intents** in the catalogue are served,
  including FX, crypto price, SSL, weather, CVE, URL scan, malware hash and
  threat intelligence.

## What this window adds

### Two intents in Mission 16 that were missing

| Intent | Endpoint | What it answers |
|---|---|---|
| `WAREHOUSE_INVENTORY` | `/api/miner/warehouse-inventory` | Days of cover, stockout risk inside a stated horizon, and a priority list, from a supplied stock snapshot |
| `SKU_IN_STOCK` | `/api/miner/sku-in-stock` | In-stock status per SKU and location, separating in stock, out of stock, stale and unknown |

Mission 16 permits permissioned or synthetic inventory records, so both are
deterministic computations over records supplied in the request. Neither
invents a number: a row without demand is reported `unknown` with the missing
field named, and a record older than `max_age_hours` is reported stale instead
of being asserted as current stock.

```bash
node scripts/test-inventory-ops.mjs    # 17 assertions
```

The endpoints are also exercised live through the local server; the same code
is reachable through MCP once deployed.

### Six truth sources for deterministic intents

See [TRUTH_SOURCES.md](TRUTH_SOURCES.md). Six keyless public APIs covering
`FX_NOW_CAD`, `FX_NOW_EUR`, `FX_NOW_SEK`, `CURRENCY_EXCHANGE_CONVERT`,
`CRYPTO_PRICE_USD` and `WEATHER_CHECK_TEMPERATURE`, each verified by a live call.
Two intents (`SSL_VERIFICATION_CERT`, `STOCK_PRICE_US_EQUITY`) are documented as
open questions because no keyless source answers them cleanly.

## MCP usage evidence

The MCP-usage gate applies to all three main tracks. Captured session:
[evidence/mcp-mission16-session.json](evidence/mcp-mission16-session.json).

Endpoint `https://praman-desk-live.vercel.app/api/mcp`, MCP JSON-RPC over
streamable HTTP, server `praman-spend-guard` 1.0.0, **29 tools** listed.

| Consumer request | Tool | Result |
|---|---|---|
| Supplier due diligence on a sanctioned entity | `screen_sanctions` | `verdict: SANCTIONED`, matched on the SDN entry, `review_required: true` |
| Registry lookup for a German bearing manufacturer | `lookup_corporate_registry` | `verdict: found`, LEI-shaped registration id, entity `ACTIVE` |
| Counterparty verification before a purchase | `verify_counterparty` | `status: verified`, registered name resolved |

Reproduce with any MCP client:

```json
{ "mcpServers": { "praman-spend-guard": { "url": "https://praman-desk-live.vercel.app/api/mcp" } } }
```

## What is deliberately not claimed

- The two new intents are **not yet registered on-chain**. They exist in
  `miner.yaml` and answer locally; the on-chain update is a separate step that
  costs gas and changes a bonded registration, so it is not bundled with an
  evaluation contribution.
- The four remaining Mission 16 gaps — `LIVE_SHELF_PRICE`, `PACKAGE_STATUS`,
  `CARRIER_SERVICEABILITY`, `LIVE_PORT_CONGESTION` — need live commercial feeds
  with redistribution rights. None is claimed here.
- Truth sources are uploaded per intent through Anjoman and need three distinct
  contributors before an intent becomes rankable. Uploading these six does not
  by itself make any intent scored.

## Next steps

1. Upload the six truth sources through Anjoman Evaluate and confirm each row
   reaches `eligible`.
2. Register the two new intents on-chain once the evaluation rows are accepted.
3. Answer the parameter-mapping question in #266, then add
   `STOCK_PRICE_US_EQUITY` if path substitution is supported.
