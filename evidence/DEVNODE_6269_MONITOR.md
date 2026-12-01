# Devnode Miner #6269 — Grading Monitor Log

**Poll command:** `node scripts/poll-devnode-miner.mjs 6269`  
**API:** https://devnode.telegraphprotocol.com/api/miners/6269  
**On-chain pin evidence:** [miner-registration-live.json](./miner-registration-live.json) (`0xf0fee7737e2d7101…`, YAML `7275880`)

---

## 2026-12-01T02:07Z (UTC) — baseline snapshot

| Metric | Value |
|--------|--------|
| Schema warnings | **0** |
| Approved | **15** |
| Queued | **19** |
| Rejected | **1** (`WASH_TRADING_DETECTION_GENERAL` **1/5**) |
| Running | **0** |

### Key intents

| Intent | State | Notes |
|--------|--------|--------|
| `WEATHER_CHECK_TEMPERATURE` | **approved** | 2/2 |
| `CONTRACT_OBLIGATION_AUDIT_GENERAL` | **approved** | 3/5 |
| `VENDOR_VERIFY_GENERAL` | **queued** | position ~7–17 (queue moving) |
| `WASH_TRADING_DETECTION_GENERAL` | **rejected** | Graded ~`2026-12-01T00:27:15Z`; prod now returns `ok: true` for PEPE + Uniswap pool POST and `WETH/USDC` GET (hotfix `7275880`). Devnode does **not** auto-re-grade rejected rows — use **new registration** (e.g. `#6270+`) with same YAML after queue drains if a green wash badge is required on-card. |

### Approved intents (15)

`INVOICE_LEDGER_RECONCILE_GENERAL`, `CORPORATE_REGISTRY_LOOKUP_GENERAL`, `REGULATORY_FILING_MONITOR_GENERAL`, `CONTRACT_OBLIGATION_AUDIT_GENERAL`, `WEB_SEARCH_GENERAL`, `ONCHAIN_TX_LOOKUP_GENERAL`, `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`, `SSL_VERIFICATION_CERT`, `TOKEN_HOLDER_COUNT_GENERAL`, `CRYPTO_PRICE_USD`, `CURRENCY_EXCHANGE_CONVERT`, `FX_NOW_CAD`, `FX_NOW_EUR`, `FX_NOW_SEK`, `WEATHER_CHECK_TEMPERATURE`.

### Still queued (19)

Includes `VENDOR_VERIFY_GENERAL`, `DOCUMENT_AUTHENTICITY_GENERAL`, `SANCTIONS_SCREENING_MATCH_GENERAL`, `PURCHASE_ORDER_VERIFY_GENERAL`, and remaining bonded catalog intents — expect **hours** for full queue drain at Devnode load.

---

## Ops checklist when grading “settles”

1. Re-run poll until `queued` → `0` or stable for **30+ minutes**.
2. If only `WASH_TRADING` stays rejected while prod smoke passes → document in submission; optional re-pin:  
   `MINER_YAML_COMMIT=152b588 node scripts/update-miner-onchain-live.mjs` (new reg ID).
3. Update `docs/HACKATHON_SUBMISSION_BLURB.md` grading table with final approved/rejected counts.
4. Paste blurb into Anjoman Season II closing form + `#showcase`.

---

## Production corroboration (wash, post-rejection)

```text
GET  /api/miner/wash-trading?subject=WETH/USDC → verdict organic, chain ethereum
POST {"question":"Check wash trading for PEPE"} → ok true, pair PEPE/WETH
POST Uniswap pool 0x88e6…5640 question → ok true, chain ethereum
```

---

## 2026-12-01T02:12Z (UTC) — follow-up polls (90s + 120s spacing)

| Metric | Value |
|--------|--------|
| Approved | **15** (unchanged) |
| Queued | **19** (unchanged) |
| Rejected | **1** (`WASH_TRADING_DETECTION_GENERAL` only) |

`VENDOR_VERIFY_GENERAL` still **queued** (position ~25–27). No new `running` graders. Queue order shuffled (`CVE_LOOKUP_CVSS` position moved) but counts stable — expect continued drain over the next hours.