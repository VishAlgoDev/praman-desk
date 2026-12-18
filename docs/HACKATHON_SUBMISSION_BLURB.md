# Telegraph Season II — Official Hackathon Submission Blurb (copy/paste)

**Last synced:** miner **#6314** on Devnode (`node scripts/poll-devnode-miner.mjs 6314`) after pin `83f1323b` tx `0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b` (block `12294906`).  
**Historical ids (not active):** #6164, #6217, #6223, #6269, #6276, #6296 and #6312 are superseded by **#6314**.
**Production:** https://praman-desk-live.vercel.app · **Repo:** https://github.com/VishAlgoDev/praman-desk · **Judge runbook:** [JUDGE.md](../JUDGE.md)

---

## Form — short title (≈80 chars)

`Praman Desk: pre-payment spend firewall, Miner #6314, 99 HTTP intents, Sepolia escrow`

---

## Form — one-paragraph pitch

Praman Desk is a fail-closed pre-payment verification layer for autonomous agents, DAO treasuries, and cross-border procurement. Before funds move or escrows settle, it runs deterministic WASM invoice math (651-byte comparator, 1,043/1,043 vectors), OFAC/GLEIF/vendor checks, Solana pre-signature Token-2022 guards, and Telegraph miner intelligence. Live at **https://praman-desk-live.vercel.app** with **29 keyless MCP tools**, **Commercial Suites #01–#58**, Alibaba/Takar Sepolia escrow proofs, and **Devnode miner #6314** (`94` bonded on-chain intents, `99` HTTP routes, `0` miner.yaml schema warnings — poll grading live). Reproduce in ~90s: [JUDGE.md](../JUDGE.md). Shareable countersign demo: **`DEMO-PO-011W`**.

---

## Track 01 — Apps & Agents (bullets for form)

- **Live app + MCP:** https://praman-desk-live.vercel.app · Streamable HTTP MCP https://praman-desk-live.vercel.app/api/mcp (**29 tools**, no API key).
- **Alibaba & Cainiao Trade Assurance:** PO-ALI-9021 WASM halt vs $80k/$20k reconciled release on Sepolia PramanEscrow v1 (single-signer, superseded) / TakarSettle (see `/api/audit/case?case=po-ali-9021`).
- **Solana Spend Guard:** pre-signature middleware blocks hijacked `@solana/web3.js` 1.95.6/1.95.7, drainers, Token-2022 TLV abuse; live Devnet settlement in [JUDGE.md](../JUDGE.md).
- **Three-party escrow (PramanEscrowV2):** `0x40959d8aaa644ea385d4fd4ab0da0258acce3564` on Ethereum Sepolia. Live deals cover an arbiter-signed reject and redo, a 0.80/0.20 split, and a timeout refund ([receipts](../evidence/praman-escrow-v2-receipts.json)).
- **Commercial Suites workbench:** https://praman-desk-live.vercel.app/desks#commercial-suites · directory `GET /api/mission/ecosystem-directory` (Tencent, Visa, ByteDance, NVIDIA, StatSeeker, P2P staking, etc.).
- **Minds / OpenClaw:** Bazaar skill `Praman_Spend_Guard` and Two-Mind spend guard patterns (see README).

---

## Track 02 — Miner (#6314) (bullets for form)

| Field | Value |
|--------|--------|
| **Devnode miner** | **#6314** `praman-compliance-miner` — https://devnode.telegraphprotocol.com/api/miners/6314 |
| **On-chain registration** | Sepolia Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` · tx `0xaa48078ea4709058d69e1149a5eb5fae748323f1709030d6b543e909a12d7c9b` (block `12294906`) |
| **YAML pin** | `83f1323b` → https://raw.githubusercontent.com/VishAlgoDev/praman-desk/83f1323b/miner.yaml |
| **Bonded intents (on-chain)** | **94** (all bonded and routable) with **99** HTTP routes served on Vercel (5 are HTTP-only expansions) |
| **Schema warnings** | **0** |
| **Grading snapshot (poll for live)** | `node scripts/poll-devnode-miner.mjs 6314` — cite live counts directly from Devnode |

**Spot-check curls (no wallet):**

```bash
curl -s "https://praman-desk-live.vercel.app/api/miner/weather-check?city=London"
curl -s -X POST "https://praman-desk-live.vercel.app/api/miner/vendor-verify" -H "Content-Type: application/json" -d "{\"company_name\":\"Siemens AG\",\"vat_id\":\"DE129274202\"}"
curl -s "https://praman-desk-live.vercel.app/api/miner/wash-trading?subject=WETH%2FUSDC"
```

---

## Track 03 — Evaluators & WASM (bullets for form)

- **WASM comparator:** https://praman-desk-live.vercel.app/comparator.wasm — `npm run comparator:test` → **1,043/1,043** bit-exact.
- **Stateful evaluator:** `POST /api/evaluator/sanctions-batch` (precision/recall/F1, zero-persistence mode).
- **EvalPool:** contributor wallet attested rows on Sepolia Devnode (see `/api/ledger` and evidence bundles in repo).
- **Empirical benchmark:** 24 fixed ground-truth tasks. Praman Desk 24/24 (median 82 ms); raw paid Telegraph route 20/24 (median 7,296 ms, one sanctions false negative); bare LLM 19/24 (median 3,269 ms). Small sample and team-authored tasks; full method and caveats in the report. Report: [WITH_VS_WITHOUT_TELEGRAPH_REPORT.md](WITH_VS_WITHOUT_TELEGRAPH_REPORT.md), reproduce with `npm run benchmark:empirical`.
- **praman-nat:** installable NVIDIA NeMo Agent Toolkit plugin with client-side spend caps and `praman_check` ([package](../packages/praman-nat/README.md)).
- **Regression gate:** `npm test` (15 stages) + `node scripts/verify-production-smoke.mjs` (8/8 prod smoke).

---

## Related wallets (Section 10 — if the form asks)

| Wallet | Role |
|--------|------|
| `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` | Primary contributor, miner operator, Sepolia settlements |
| `0x497FF1bE8cc0C95A7a14165A4999768C47fc0109` | Secondary EvalPool wallet (disclose if “related addresses” requested) |

---

## Discord #showcase (single MEE6-safe post)

Use verbatim from [DISCORD_SHOWCASE_SINGLE_POST.md](./DISCORD_SHOWCASE_SINGLE_POST.md) (update grading line after `poll-devnode-miner.mjs` stabilizes).

---

## Anjoman dashboard apps

Refresh listings per [ANJOMAN_LISTING_REFRESH.md](./ANJOMAN_LISTING_REFRESH.md) — pin **#6314**, **35/66**, Commercial Suites, and `JUDGE.md` quickstart.

---

## Limitations (honest disclosure for judges)

- All Sepolia / Devnet settlements are **testnet** USDC/SOL, not mainnet custody.
- **99** HTTP routes vs **94** bonded intents: the extra routes are HTTP-only expansions and are not part of the bonded registration (the Diamond allowlist now covers all 94).
- Walkthrough video optional; `JUDGE.md` + live curls are the primary independent verification path.