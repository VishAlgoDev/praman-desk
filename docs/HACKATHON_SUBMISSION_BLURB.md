# Telegraph Season II — Official Hackathon Submission Blurb (copy/paste)

**Last synced:** miner **#6312** on Devnode (`node scripts/poll-devnode-miner.mjs 6296`) after pin `69dadc8` tx `0x75b12c7cee042d3d...` (block `12248889`).  
**Prior #6269 / #6276:** #6269 (28/35 approved) and #6276 (pinned pre-fix `7275880`) superseded by **#6296** with live parallel CVE, wash `K/M/B+TVL`, weather units, and `miner.yaml` alias fixes deployed.  
**Production:** https://praman-desk.vercel.app · **Repo:** https://github.com/VishAlgoDev/praman-desk · **Judge runbook:** [JUDGE.md](../JUDGE.md)

---

## Form — short title (≈80 chars)

`Praman Desk: pre-payment spend firewall, Miner #6312, 66 HTTP intents, Sepolia escrow`

---

## Form — one-paragraph pitch

Praman Desk is a fail-closed pre-payment verification layer for autonomous agents, DAO treasuries, and cross-border procurement. Before funds move or escrows settle, it runs deterministic WASM invoice math (651-byte comparator, 1,043/1,043 vectors), OFAC/GLEIF/vendor checks, Solana pre-signature Token-2022 guards, and Telegraph miner intelligence. Live at **https://praman-desk.vercel.app** with **29 keyless MCP tools**, **Commercial Suites #01–#58**, Alibaba/Takar Sepolia escrow proofs, and **Devnode miner #6312** (`35` bonded on-chain intents, `66` HTTP routes, `0` miner.yaml schema warnings — poll grading live). Reproduce in ~90s: [JUDGE.md](../JUDGE.md). Shareable countersign demo: **`DEMO-PO-011W`**.

---

## Track 01 — Apps & Agents (bullets for form)

- **Live app + MCP:** https://praman-desk.vercel.app · Streamable HTTP MCP https://praman-desk.vercel.app/api/mcp (**29 tools**, no API key).
- **Alibaba & Cainiao Trade Assurance:** PO-ALI-9021 WASM halt vs $80k/$20k reconciled release on Sepolia `PramanEscrow` / TakarSettle (see `/api/audit/case?case=po-ali-9021`).
- **Solana Spend Guard:** pre-signature middleware blocks hijacked `@solana/web3.js` 1.95.6/1.95.7, drainers, Token-2022 TLV abuse; live Devnet settlement in [JUDGE.md](../JUDGE.md).
- **Commercial Suites workbench:** https://praman-desk.vercel.app/desks#commercial-suites · directory `GET /api/mission/ecosystem-directory` (Tencent, Visa, ByteDance, NVIDIA, StatSeeker, P2P staking, etc.).
- **Minds / OpenClaw:** Bazaar skill `Praman_Spend_Guard` and Two-Mind spend guard patterns (see README).

---

## Track 02 — Miner (#6296) (bullets for form)

| Field | Value |
|--------|--------|
| **Devnode miner** | **#6296** `praman-compliance-miner` — https://devnode.telegraphprotocol.com/api/miners/6312 |
| **On-chain registration** | Sepolia Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` · tx `0x75b12c7cee042d3d08e87b467c2e28d4db029c195ceedb0dc2552c4a7f3cb5fa` (block `12248889`) |
| **YAML pin** | `69dadc8` → https://raw.githubusercontent.com/VishAlgoDev/praman-desk/69dadc8/miner.yaml |
| **Bonded intents (on-chain)** | **35** (Diamond facet allowlist cap; full **66** served over HTTP on Vercel — e.g. `GAS_PRICE_GENERAL` is HTTP-only, not bonded) |
| **Schema warnings** | **0** |
| **Grading snapshot (poll for live)** | `node scripts/poll-devnode-miner.mjs 6296` — cite live counts directly from Devnode |

**Spot-check curls (no wallet):**

```bash
curl -s "https://praman-desk.vercel.app/api/miner/weather-check?city=London"
curl -s -X POST "https://praman-desk.vercel.app/api/miner/vendor-verify" -H "Content-Type: application/json" -d "{\"company_name\":\"Siemens AG\",\"vat_id\":\"DE129274202\"}"
curl -s "https://praman-desk.vercel.app/api/miner/wash-trading?subject=WETH%2FUSDC"
```

---

## Track 03 — Evaluators & WASM (bullets for form)

- **WASM comparator:** https://praman-desk.vercel.app/comparator.wasm — `npm run comparator:test` → **1,043/1,043** bit-exact.
- **Stateful evaluator:** `POST /api/evaluator/sanctions-batch` (precision/recall/F1, zero-persistence mode).
- **EvalPool:** contributor wallet attested rows on Sepolia Devnode (see `/api/ledger` and evidence bundles in repo).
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

Refresh listings per [ANJOMAN_LISTING_REFRESH.md](./ANJOMAN_LISTING_REFRESH.md) — pin **#6296**, **35/66**, Commercial Suites, and `JUDGE.md` quickstart.

---

## Limitations (honest disclosure for judges)

- All Sepolia / Devnet settlements are **testnet** USDC/SOL, not mainnet custody.
- **66** HTTP intents vs **35** bonded: on-chain `updateMiner` for 64+ intents reverts until Telegraph expands the Diamond intent allowlist.
- Walkthrough video optional; `JUDGE.md` + live curls are the primary independent verification path.