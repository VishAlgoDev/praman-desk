# Carrier EDI and port manifest ingestion

Three shipping intents used to answer from a text model alone, so a prompt
carrying an actual carrier record was answered as if it carried none. This
adds a deterministic reader for the two formats shippers actually forward,
and feeds the parsed record into those intents.

## What is accepted

| Input | Parameter | Format |
|---|---|---|
| Carrier shipment status | `edi` (alias `edi214`, `carrier_edi`) | ANSI X12 214, `ST*214` / `AT7*` segments |
| Port or terminal manifest | `manifest` (alias `port_manifest`) | JSON object with container, vessel, ETA, discharge status, holds |

The X12 reader is also applied to the free-text `query` when the query itself
contains 214 segments, so a pasted message works without naming the parameter.

## What it extracts

- **Identity** — SCAC, shipment id, PRO number, container, vessel, voyage, port.
- **Events** — one entry per `AT7`, with the code, the published description,
  the reported timestamp and the location in force at that point.
- **Delivery** — only `D1` (completed unloading at the delivery location) sets
  `delivered_at`. Arrival codes `K1`/`X1`/`X5` do not, because arriving is not
  delivering.
- **Exceptions** — `PR` (customs hold), `SD`/`AP`/`AH` (delay, failed delivery
  attempt) and manifest holds.

An `AT7` code outside the published 214 set is reported as
`Carrier status code ZZ (not in the published 214 set)`. It is never mapped to
a plausible meaning the carrier did not send.

## Effect on the intents

| Intent | Without a record | With a record |
|---|---|---|
| `DELIVERY_WINDOW_VERIFY_GENERAL` | window parsed from prose | verdict from the carrier's own delivery timestamp against the stated window, including minutes late or early |
| `SHIP_RATE_ETA_GENERAL` | list-rate model only | carrier ETA, latest status and exceptions, with the rate model kept as a separate estimate |
| `SHIPMENT_DELAY_RISK_GENERAL` | keyword scoring over prose | risk from hold and delay codes, plus ETA against a promised time |

Abstention is preserved. A held shipment returns `Held in transit` with
`within_window: null` rather than a guess, and a record with no stated window
returns `Delivered, no window to check`.

## Time handling

Carrier timestamps carry no timezone. They are compared as reported and the
response states this in `time_basis`; no offset is invented and no `Date`
round-trip is applied to the clock time.

## Verification

`node scripts/test-carrier-edi.mjs` — 37 assertions over parsing, window
comparison, risk scoring and all three intents, using the fixtures in
`data/fixtures/carrier-edi/`.

The endpoint suite also pins the commerce intents the devnode rejected on
2026-12-08 at 0/5 to 2/5, so a regression fails locally instead of at the
devnode: `DELIVERY_WINDOW_VERIFY_GENERAL`, `FARE_RULE_VERIFY_GENERAL`,
`INVOICE_LEDGER_RECONCILE_GENERAL`, `CONTRACT_OBLIGATION_AUDIT_GENERAL`,
`RETURN_POLICY_VERIFY_GENERAL`, `SLA_COMPLIANCE_GENERAL`,
`PAYMENT_METHOD_VERIFY_GENERAL`, `TRANSACTION_RISK_GENERAL`.

No manifest change and no on-chain registration is included: the three intents
are already registered, so this raises their accuracy without gas.
