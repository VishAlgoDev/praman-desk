# ERP purchase-order ingestion

Signed webhook that maps NetSuite and SAP purchase orders into one normalized
order and audits the arithmetic before anything reaches a verdict.

**Status:** implemented and covered by tests; not yet deployed. The roadmap line
stays under IN PROGRESS until it answers on the live deployment.

## Route

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/integrations/erp/po` | Probe: whether a secret is configured, the signature scheme, accepted shapes |
| POST | `/api/integrations/erp/po` | Ingest one purchase order |

## Authentication

HMAC-SHA256 over `<x-praman-timestamp>.<raw body>`, hex encoded, sent in
`x-praman-signature` (a `sha256=` prefix is accepted). Timestamps outside a
300-second window are rejected. Comparison is constant time.

```
secret   = ERP_PO_WEBHOOK_SECRET          # or ERP_PO_WEBHOOK_SECRET_<VENDOR>
signed   = f"{timestamp}.{raw_body}"
signature = hex(hmac_sha256(secret, signed))
```

The signature is verified on the raw bytes before parsing, so a tampered payload
never reaches the arithmetic engine. With no secret configured the route answers
`503 webhook_not_configured`; an unsigned ingest path is never opened.

## Accepted shapes

NetSuite:

```json
{ "tranid": "NS-PO-10482", "entity": {"name": "Schaeffler AG"}, "currency": "EUR",
  "item": [{"item": "BRG-6205", "quantity": 10, "rate": 120.50, "amount": 1205.00, "quantityreceived": 10}],
  "subtotal": 1564.96, "taxTotal": 125.20, "shippingCost": 45.00, "total": 1735.16, "approval_cap": 5000 }
```

SAP:

```json
{ "EBELN": "4500012345", "LIFNR": "Siemens AG", "WAERS": "EUR",
  "items": [{"MATNR": "MTR-3300", "MENGE": 3, "NETPR": 250.00, "NETWR": 750.00, "WEMNG": 3}],
  "NETWR": 2750.00, "MWSBT": 275.00, "FRKST": 0, "grand_total": 3025.00, "approval_cap": 10000 }
```

A payload matching neither shape returns `insufficient_evidence` with reason
`unknown_shape`. It is never partially mapped.

## Verdicts

| Verdict | Meaning |
|---|---|
| `VERIFIED` | Line arithmetic, subtotal, total and delivery quantities reconcile, and the amount check passed |
| `DISCREPANCY` | A line total, subtotal or grand total does not add up |
| `PARTIAL_DELIVERY` | Arithmetic reconciles but received quantity is short on at least one line |
| `HELD` | Total exceeds the approval cap, or the amount check did not pass |
| `insufficient_evidence` | Unknown shape, or no line items to check |

## Tests

```bash
node scripts/test-erp-po.mjs          # 19 assertions: shapes, arithmetic, signature
node scripts/test-endpoints-local.mjs # HTTP: both fixtures, under-delivery, unknown shape,
                                      # tampered body, stale timestamp, unconfigured secret
```

Fixtures live in `data/fixtures/erp-po/`.

## Not done

No MCP tool is registered for this route. Ingest requires the shared webhook
secret, which an agent client does not hold, so exposing it on the agent surface
would either leak the secret or create an unsigned path.
