# Zero-Trust Brutal Auditor Report — 2026-12-01

**Assumption:** All prior agent claims are false until re-measured.  
**Sources:** Live Devnode `#6269`, GitHub `telegraphprotocol/bounties`, production probes, repo `evidence/*`.

---

## Verdict (one line)

**Breadth of product and tests is strong; Track 02 miner card is not prize-winning yet (4 Devnode rejections including chronic VENDOR); competitors win on live volume, transparency UX, and shipped mission apps—not on deeper WASM/escrow alone.**

---

## Ground truth — Praman #6269 (2026-12-01T04:03Z)

| Metric | Value |
|--------|--------|
| Bonded intents | 35 |
| HTTP-only catalog | +31 (66 total routes) |
| YAML warnings | 0 |
| **Approved** | **28** |
| **Queued** | 3 (`GRID_POWER_PRICE`, `THREAT_INTELLIGENCE`, `TELEGRAPH_KNOWLEDGE`) |
| **Rejected** | **4** |

**Rejections (do not bury):**

| Intent | Score | Note |
|--------|-------|------|
| `VENDOR_VERIFY_GENERAL` | 2/5 | Also rejected on deregistered `#6217` (1/5) — **systemic** |
| `WASH_TRADING_DETECTION_GENERAL` | 1/5 | Prod POST/GET pass today; card frozen |
| `URL_SCAN_VERDICT` | 0/2 | Prod `paypa1.com` → malicious via probe script |
| `CVE_LOOKUP_CVSS` | 0/2 | Prod `CVE-2024-3094` → ok via probe script |

**Implication:** Judges reading Devnode see **4 red intents** on your flagship miner. Local/`npm test` green does not override Devnode card.

---

## What competitors are doing (Telegraph GitHub + public behavior)

| Actor | Signal | What they're optimizing |
|--------|--------|-------------------------|
| **NFT KING (`nftkingiii`)** | [Issue #243](https://github.com/telegraphprotocol/bounties/issues/243) | Production **Kiosk** (Virtuals ACP) + **Lookout** (OpenClaw); **files protocol bugs** with receipts when rank-1 miners return HTML/null gas |
| **Dossier** (per master plan audit) | Public **`/ledger`** | **Transparency moat** — 266+ calls, settlements visible to judges without wallet |
| **a1-preflight / txlens / chainsight** (historical Devnode) | ~1.3k–1.6k requests, **136 intents** | **Volume + coverage** for epoch scoring (you bond 35) |
| **Chrysolite494** | Supplier Detective / Minds | Ahmed Ali thread — **narrative + Minds** integration, not WASM depth |
| **Shreshth / Counterproof** | Issue #226 etc. | Exposes **single-miner false safe** URLs — judges reward **cross-miner** stories |
| **Protocol team (`garter-black`)** | Merged evaluator PRs | Track 03 bar is **upstream deterministic adapters**, not app polish |

**Trend:** Active finalists **ship narrow mission apps + public proof + GitHub paper trail**, not monolithic 66-route portals alone.

---

## What we actually have (verified strengths)

- **Track 01 depth:** Alibaba/Takar escrow, Solana spend guard, Tencent/ByteDance/Commercial Suites, 29 MCP tools, `JUDGE.md` curls — **real differentiation**.
- **Track 03 assets:** WASM 1,043 vectors, eval scripts, LoRA packages in repo — **credible** if PRs merged and EvalPool cited honestly.
- **Engineering discipline:** `npm test`, production smoke, dynamic solver preserved — **not vapor**.
- **Narrative ammo:** Multi-miner arbitration vs Supplier Mind / Counterproof failures (documented in `MASTER_OMNIBUS` §11.6) — **use it publicly** with issue links.

---

## What we are *not* (agent slop to delete from submissions)

- **“Undisputed triple-track dominance”** — Devnode rejects and queue disprove.
- **Epoch #1 / 0.996 avg** — verify **current** epoch on Anjoman before claiming; stale Nov 26 copy in `SUBMISSION_DRAFTS_SEASON2.md`.
- **“30 MCP tools” vs 29**, **#6164 vs #6269**, **#6265 in E2E audit** — doc drift erodes judge trust.
- **Track 3 upstream PRs “mergeable”** — `gh` shows **CLOSED** with `mergedAt: null` on at least #222; **re-verify merge** before claiming bounty credit.
- **66 intents “on miner”** — only **35 bonded**; rest is HTTP until Diamond allowlist expands.

---

## Priority actions (brutal order)

### P0 — Before form deadline (today)

1. **Submit** using `docs/HACKATHON_SUBMISSION_BLURB.md` with **honest** grading: 28/35 approved, list 4 rejects + mitigation.
2. **Anjoman** paste refresh (`docs/ANJOMAN_LISTING_REFRESH.md`) — pin **#6269**, not #6164/#6217.
3. **One Discord showcase** (`docs/DISCORD_SHOWCASE_SINGLE_POST.md`).

### P1 — Miner card (48h)

1. **Vendor:** Capture Devnode grader prompts (if exposed) or replay `eval-data/vendor_*.jsonl` + add regression for failing shapes; **2/5 is recurring**.
2. **URL / CVE / Wash:** Run expanded grader battery locally; fix field-level mismatches; **re-register #6270+** (rejections do not auto-clear).
3. **Stop re-pin churn** until P1 tests pass — each pin burns gas and resets narrative.

### P2 — Competitive positioning (judges, not engineers)

1. **Publish one GitHub issue or #showcase reply** contrasting your stack with **#243-style** failures (deterministic gas, fail-closed JSON) — same playbook as NFT KING.
2. **Ledger transparency:** Prominent **export/search of `/api/ledger`** (Dossier parity) — you already have data in Desk 2.
3. **One mission vertical demo video** (60s): Siemens vendor + PO WASM + escrow tx — not 5m generic walkthrough.
4. **Peer activation:** Offer keyless MCP in #hackathon (rubric 5 pts) with reproducible `DEMO-PO-011W`.

### P3 — Post-hackathon

1. Diamond **allowlist** follow-up with Telegraph for intents 36–66.
2. Narrow **routable** bonded set with **all approved** beats **35 mixed with 4 rejects**.

---

## Auditor sign-off

| Area | Grade | Note |
|------|-------|------|
| Code/test hygiene | **A-** | Green gates; prod probes pass |
| Devnode miner card | **C+** | 4 rejects; vendor chronic |
| GitHub/protocol presence | **B-** | Strong issues narrative unused; Track 3 merge unclear |
| Go-to-market vs competitors | **B** | Deep product, weaker transparency/volume story |
| Submission readiness | **B+** | Blurb ready; must not oversell |

**Next single action:** Fix vendor grader failures → re-pin → update blurb counts → submit form.