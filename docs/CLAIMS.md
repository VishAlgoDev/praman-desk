# Claims ledger

Every number in the judge-facing docs must be re-derivable from an artifact in this
repository or from a public endpoint. `npm run verify:claims` enforces this; it runs
last in `npm test` and in CI.

Rule: change the artifact first, then the docs. Never edit a doc number to match a
memory of what the system used to do.

| Claim | Value | Source of truth | Verify |
|---|---|---|---|
| Benchmark arms (24 tasks) | A 19, B 20, C 24 | `benchmark/empirical-results.json` (`tasks[].arms[].pass`) | `npm run verify:claims` |
| MCP tool count | 29 | `TOOLS` in `mcp/server.mjs` | `npm run verify:claims` |
| Sanctions corpus | 20,022 (19,629 SDN + 393 non-SDN) | `data/sdn-snapshot.json` (`count`, `sdn_count`) | `npm run verify:claims` |
| Comparator vectors | 1,043 | `comparator/test-comparator.mjs` output | `npm run comparator:test` |
| Bonded intents | 94 | Devnode `#6314` `supported_intents` | `curl -s https://devnode.telegraphprotocol.com/api/miners/6314` |
| HTTP routes | 99 | `/api/business` `httpIntentCount` | `curl -s https://praman-desk-live.vercel.app/api/business` |
| Pinned `miner.yaml` | commit `83f1323b`, tx `0xaa48078e…2d7c9b`, block 12294906 | `evidence/miner-registration-live.json` | compare against Devnode `yaml_url` |
| Paid calls / spend | 32 calls, $0.30 test-USDC | `/api/ledger` `totalPaidCalls`, `totalSpentUsd` | `curl -s https://praman-desk-live.vercel.app/api/ledger` |
| Live host | `praman-desk-live.vercel.app` | 200 on `/api/health` | `npm run verify:urls` |

## Known deltas (disclosed, not hidden)

- The sanctions corpus refreshes at runtime. `data/sdn-snapshot.json` holds 20,022 and is what this ledger
  cites; `refreshSdnInBackground()` in `src/handlers.mjs` also pulls the treasury.gov CSVs at boot, so
  `/api/health` `sdnEntriesLoaded` can report a larger number (20,028 observed on 2026-12-20, six entries
  added upstream). Neither figure is written into prose as the live count: the snapshot is the artifact, the
  endpoint is what is loaded, and the endpoint is authoritative for any given boot.
- The pinned `miner.yaml` description says "20,023 runtime records". The runtime loads
  20,022 (`data/sdn-snapshot.json`). The YAML is pinned on-chain, so it is left as
  registered rather than silently re-hashed.
- `miner.yaml` declares 96 intent entries; Devnode registers 94.
  `MINING_INTELLIGENCE_GENERAL` and `MULTI_MINER_DISCREPANCY_ARBITRATION` are served over
  HTTP but are not in the registration's `supported_intents`.
- Benchmark arm A answers are carried forward from the 2026-12-03 run, not re-run on
  2026-12-04. The report states this; the README states it.
- The five standalone app domains without `-live` are switched off. Docs link the
  `-live` variants, which respond.

## Intentionally historical (excluded from the checker)

`evidence/`, `CHANGELOG.md`, `docs/HONEST_MASTER_HANDOVER_AND_AUDIT.md`, and the published
video scripts (`docs/SHOWCASE_*`, `docs/DEMO_60S_SIEMENS_SCRIPT.md`,
`docs/RECORD_30SEC_HUMAN_VOICE.md`) record what was true when they were written. They are
not edited to match the present, and the checker skips them.
