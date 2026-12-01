# P3 — Bonded intent strategy (post-deadline)

## Constraint

Sepolia Diamond `updateMiner` **reverts** beyond **35** allowed intents (`MinerRegistryFacet: unsupported intent`). **66** routes on Vercel; **31** catalog intents remain HTTP-only.

## Options

1. **Chase allowlist** — Track issue/Discord with Telegraph for intents `36–66` bond batch.
2. **Green shrink** — Drop bonded intents that stay rejected after two re-pins; keep **approved-only** set for epoch scoring (quality > advertised breadth).
3. **Split miners** — Secondary registration for catalog-only YAML (separate slug) if wallet/gas budget allows.

## Current rejected set (monitor after #6270 pin)

- `VENDOR_VERIFY_GENERAL`, `WASH_TRADING_DETECTION_GENERAL`, `URL_SCAN_VERDICT`, `CVE_LOOKUP_CVSS`

Do **not** bond new intents until these pass `node scripts/run-devnode-grader-battery.mjs`.