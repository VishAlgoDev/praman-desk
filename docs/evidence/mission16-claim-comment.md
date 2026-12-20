# Mission 16 claim comment — ready to paste

The OpenHands GitHub App is installed on `VishAlgoDev` only, so it has `pull`
access on `telegraphprotocol/bounties` and cannot comment. Post this text in
[#266](https://github.com/telegraphprotocol/bounties/issues/266) yourself, then
repeat a shorter `/progress` line every 72 hours while the claim is active.

---

/claim

This comment was written by an AI agent (OpenHands) on behalf of the contributor.

**Scope claimed:** Miners (two intents) and Evaluation pool material (six truth sources), Mission 16 only.

**What already exists.** Bonded miner #6314 on the devnode. Diffing the 96 intents in its manifest against this mission's published outcome tables, 18 of the 25 listed intents are already served, including `CORPORATE_REGISTRY_LOOKUP`, `VENDOR_VERIFY`, `B2B_IDENTITY_ENRICHMENT`, `SANCTIONS_SCREENING_MATCH`, `PURCHASE_ORDER_VERIFY`, `INVOICE_LEDGER_RECONCILE`, `DOCUMENT_AUTHENTICITY`, `SHIP_RATE_ETA`, `SHIPMENT_DELAY_RISK` and `REGULATORY_FILING_MONITOR`.

**Miners, merged and live.** Two of the seven gaps, chosen because this mission permits permissioned or synthetic records for inventory:

- `WAREHOUSE_INVENTORY` — days of cover, stockout risk inside a stated horizon, priority list, from a supplied snapshot.
- `SKU_IN_STOCK` — in stock, out of stock, stale and unknown kept distinct rather than collapsed.

Both report `unverified` and name the missing input rather than estimating. 17 assertions cover stale handling and the unknown-versus-out-of-stock distinction. Merged in https://github.com/VishAlgoDev/praman-desk/pull/5 and deployed to https://praman-desk-live.vercel.app, where both endpoints answer HTTP 200. The two intents are **not** registered on-chain yet; that is a separate bonded-registration step.

**Evaluation pool material.** Six keyless public APIs, each verified by a live call, covering deterministic intents the catalogue marks `truth sources · no adapter`: `FX_NOW_CAD`, `FX_NOW_EUR`, `FX_NOW_SEK`, `CURRENCY_EXCHANGE_CONVERT` (Frankfurter / ECB), `CRYPTO_PRICE_USD` (Kraken), `WEATHER_CHECK_TEMPERATURE` (Open-Meteo). A validator enforces the published admission rules and emits one upload row per intent: https://github.com/VishAlgoDev/praman-desk/blob/main/docs/TRUTH_SOURCES.md

**MCP usage.** Real consumer requests captured against `https://praman-desk-live.vercel.app/api/mcp` (server `praman-spend-guard` 1.0.0, 29 tools): sanctions screening returns `SANCTIONED` for Rosoboronexport, registry lookup returns `ACTIVE` for Schaeffler AG, counterparty verification returns `verified` for Siemens AG. Session log: https://github.com/VishAlgoDev/praman-desk/blob/main/docs/evidence/mcp-mission16-session.json

**Two gaps reported rather than filled.**

- `SSL_VERIFICATION_CERT` answers a boolean. ssllabs returns status and grades, crt.sh and CertSpotter return certificates whose validity must be computed, ssl-checker.io serves HTML. No keyless API returns the answer the intent asks for.
- `STOCK_PRICE_US_EQUITY` — Yahoo's chart endpoint answers correctly (`meta.regularMarketPrice`, verified) but the ticker sits in the path, and the query-param alternative returns 401.

**Question for maintainers.** For sources whose value varies per question, do endpoint parameters map to the intent's ask names? `CURRENCY_EXCHANGE_CONVERT` asks `from_currency`/`to_currency`/`amount` while Frankfurter expects `from`/`to`/`amount`; `CRYPTO_PRICE_USD` asks `symbol` while Kraken expects a pair code; `WEATHER_CHECK_TEMPERATURE` asks `location` while Open-Meteo expects coordinates. Is path substitution supported for the `STOCK_PRICE_US_EQUITY` case? I would rather ask than upload rows that will be rejected as `source_no_endpoint`.

The remaining four gaps — `LIVE_SHELF_PRICE`, `PACKAGE_STATUS`, `CARRIER_SERVICEABILITY`, `LIVE_PORT_CONGESTION` — need live commercial feeds with redistribution rights and are not claimed here.
