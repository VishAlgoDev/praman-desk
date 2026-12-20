# Roadmap decision — carrier EDI and port manifest before the persistent ledger

Recorded 2026-12-18, closing Step 6 of `.agents_tmp/PLAN.md`. Two items were
left IN PROGRESS in `public/roadmap/index.html`; one is now scheduled and the
other deferred with a reason.

## Chosen next: carrier EDI and port manifest ingestion beyond PierPass JSON

It extends a path that already exists — the PierPass JSON ingestion feeding
`SHIP_RATE_ETA_GENERAL`, `DELIVERY_WINDOW_VERIFY_GENERAL` and
`SHIPMENT_DELAY_RISK_GENERAL` — so the work is data-shape mapping rather than
new infrastructure. It needs no secrets, no migration and no connection pool,
which keeps the keyless, serverless constraint intact. It also raises accuracy
on intents the miner already serves, instead of adding surface area that would
need its own claims and evidence.

**Implemented 2026-12-20.** `src/integrations/carrier-edi.mjs` reads ANSI X12
214 status messages and port manifest JSON and feeds the three intents.
`scripts/test-carrier-edi.mjs` holds 37 assertions and
`docs/CARRIER_EDI_INGESTION.md` states what the parser does and refuses to do.
No manifest change, no registration, no gas.

## Deferred: persistent Postgres/AlloyDB pilot ledger

This is the more valuable long-term item and the wrong next one. It requires a
managed database, connection secrets and a migration path, none of which fit a
Vercel function deployment that is currently stateless and keyless, and it
carries no evaluation upside until there is a pilot tenant whose durability
requirement justifies the operational cost. The in-memory ledger plus
`public/ledger-snapshot.json` remains adequate for demonstration and audit.

It stays on the roadmap, unscheduled, with the condition for revisiting it
stated: a paying pilot that needs durable multi-tenant history.
