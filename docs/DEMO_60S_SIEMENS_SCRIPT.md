# 60-second vertical demo script (Siemens → WASM → Escrow)

**Audience:** Judges / Ahmed Ali Minds thread  
**Capture:** Screen Studio 1080p, no wallet chrome

| Time | Action | URL / command |
|------|--------|----------------|
| 0–10s | Vendor statutory check | `curl -X POST …/api/miner/vendor-verify` body `{"company_name":"Siemens AG","vat_id":"DE129274202"}` → **COMBINED VERDICT: APPROVED** |
| 10–25s | WASM PO reconcile | Desk 0 or `POST /api/trade-assurance/audit` PO-ALI-9021 → **-$20k halt / $80k+$20k split** |
| 25–45s | Shareable case + countersign | `https://praman-desk.vercel.app/api/audit/case?case=po-ali-9021` · mention **`DEMO-PO-011W`** |
| 45–60s | On-chain proof | `https://praman-desk.vercel.app/ledger` → Sepolia tx link · **`/api/mcp`** keyless |

**Voiceover one-liner:** *Deterministic vendor + WASM math before USDC moves — reproduced in 90s via `JUDGE.md`, no API keys.*