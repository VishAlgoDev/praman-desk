# Devnode Miner #6276 — Re-pin after grader battery (2026-12-01)

- **Tx:** `0xc9fb68e75f0071151624227fe669d10629c809cb0fc6c0ef618e1f65a1bfd7a3` (block `12248025`)
- **Prior ID:** `#6269`
- **Poll:** `node scripts/poll-devnode-miner.mjs 6276`
- **Pre-pin fixes:** vendor SAP VAT alias, URL `risk_level`, wash `verdict:` summaries, CVE static + nested `input`, `gas_price_gwei`, Devnode `input` unpack in handlers
- **Gate:** `npm test` includes `scripts/run-devnode-grader-battery.mjs` (0 fails)