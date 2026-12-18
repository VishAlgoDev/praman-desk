# GitHub / Discord counterpost — GAS_PRICE (Issue #243)

**Context:** [telegraphprotocol/bounties#243](https://github.com/telegraphprotocol/bounties/issues/243) — rank-1 miner billing for HTML instead of `gas_price_gwei`.

## Comment (paste on #243 or #showcase)

Praman Desk serves **`gas_price_gwei`** via **HTTP expansion** route `GET /api/miner/gas-price?chain=ethereum|base|sepolia` (not in the **35** bonded Diamond allowlist for Devnode **#6296**). Returns numeric gas from Blockscout JSON stats, not HTML gateways. Fail-closed when no numeric field is present.

```bash
curl -s "https://praman-desk-live.vercel.app/api/miner/gas-price?chain=ethereum"
curl -s "https://praman-desk-live.vercel.app/api/miner/gas-price?chain=base"
```

Expected: `ok: true`, `gas_price_gwei` > 0, `chain` matches query.  
Live app + ledger: https://praman-desk-live.vercel.app/ledger · Judge runbook: https://praman-desk-live.vercel.app/JUDGE.md (repo `JUDGE.md`).