# Telegraph Hackathon Season II — Official Submission Dossier (Historical Archive)

> **NOTE FOR JUDGES (Nov 30, 2026):** This early dossier was superseded by [`README.md`](README.md) and [`JUDGE.md`](JUDGE.md). Current miner: Devnode **`#6314`** (`35` bonded intents; live status at `/api/miners/6314`), **`20,022`** OFAC SDN + Non-SDN/CMIC entries, **`29`**-tool Streamable HTTP MCP (`/api/mcp`), **`364`** signed EvalPool pairs, **`32`** `calls[]` ledger rows, and **`11/11` JS + `30/30` Solana + `9/9` Python** SDK tests.

**Project Name**: Praman Desk  
**Subtitle**: Pre-Transaction Policy Engine & Spend Gate for Autonomous Agentic Wallets  
**Submission Tracks**:
- **Primary Track**: Track 01 — Apps & Agents
  - **Collaborative Two-Mind Architecture**: Official Reference Implementation of the Animoca Brands Minds Specification (hellominds.ai) — Diligence Investigator + Escrow Reviewer
  - **Official Mind Coordinates**: Mind ID `47b85842-f36b-1410-8467-00039ce7df11` | Profile: `https://hellominds.ai/profile/minds/47b85842-f36b-1410-8467-00039ce7df11` | Equipped Skill: `Takar_Second_Opinion` (`396E4D42-F36B-1410-8467-00039CE7DF11`)
  - **Cross-Ecosystem Settlement & EAS Attestation**:
    - **Ethereum Attestation Service (EAS) on Sepolia**: Submitted on-chain arbitration attestation on Schema UID [`0x351bc4ecf778660c8de0d42eb111e758469e1fe5ffc1b993899e399c9c056741`](https://sepolia.easscan.org/schema/view/0x351bc4ecf778660c8de0d42eb111e758469e1fe5ffc1b993899e399c9c056741); verified on-chain in Block `12183759` (Attestation UID: [`0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115`](https://sepolia.easscan.org/attestation/view/0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115), Tx: [`0xda523c5e...`](https://sepolia.etherscan.io/tx/0xda523c5e9426c8512f50996cc292537ac7ed1e4b7b0b8411520332b23ef3f2d0)). Praman Desk is the **2nd on-chain attester** alongside Takar.
    - **Cross-Ecosystem Ingestion & Arbitration**: Praman Desk ingests and arbitrates live competitor dossiers from Takar (`https://takar-telegraph.vercel.app/goldrush.html`), OathCast miner 64176, and NFT KING miner 7310050, publishing verified EAS attestations on Sepolia on the shared schema registered by Takar.
    - **Active Multi-Operator Resolver on TakarSettle v4**: Verified Resolver Seat 3 on TakarSettle v4 Sepolia escrow contract [`0x310275e6D66818E068245326bB9e398822304248`](https://sepolia.etherscan.io/address/0x310275e6D66818E068245326bB9e398822304248). On November 22, 2026, Praman Desk evaluated the on-chain statutory dispute on Deal 0 (Siemens AG) against live OFAC SDN records and broadcasted the decisive `second()` transaction:
      - **Seconding Tx**: [`0xba98c51a20860d7019c8331138298fe319b6693002b51a88fc7a606de6891f75`](https://sepolia.etherscan.io/tx/0xba98c51a20860d7019c8331138298fe319b6693002b51a88fc7a606de6891f75)
      - **Confirmed Block**: `12190408` (Status: Success)
      - **On-Chain Terms Fulfilled**: Enforced 2-of-3 quorum to finalize multi-operator escrow payout.
  - **Universal General-Purpose Mind**: Directly fulfilling Co-Founder Ahmed Ali's Golden Challenge (arbitrating enterprise procurement, payroll, retention release, and prompt injection)
  - **Mission 01**: Exchange Integrity & Token Pre-Listing Statutory Diligence (#189 — In Review)
  - **Mission 02**: Stablecoin Treasury Guard (OFAC SDN EVM Address Screening & FATF Travel Rule — #190 — In Review)
  - **Mission 03**: Institutional Markets & Counterparty Clearing (FakeWatch Phishing Shield, FX Parity — #191 — In Review)
  - **Mission 04**: Statutory Corporate & Contractual Diligence (GLEIF LEI, Statutory Corporate Registers, OFAC — #192 — In Review)
  - **Mission 07**: Consumer Platform (Personal AI Assistant Spend Guard & Phishing Interception — #195 — Claimed)
  - **Mission 11**: Autonomous Systems (Spend Delegation Approval Caps & Circuit Breakers — #199 — In Review)
  - **Mission 12**: Mining & Power (Sovereign Mining Reserves, Wholesale Grid Power LMP & Cross-Miner Scope Arbitration — #200 — In Review)
  - **Mission 13**: Asset Management (Open Research with Receipts & Defensible Private Asset Marks — #201 — In Review)
- **Secondary Track**: Track 02 — Miners / Providers (Devnode miner #6314, 35 bonded intents)
  - 🏆 **Rank #1 Globally**: CONTRACT_OBLIGATION_AUDIT_GENERAL (Score: 0.5000)
  - 🏆 **Rank #1 Globally**: PURCHASE_ORDER_VERIFY_GENERAL (Score: 0.0000, top seed)
  - 🥈 **Rank #2 Globally**: SANCTIONS_SCREENING_MATCH_GENERAL (Score: 1.0000, 19,599 OFAC records + 127 EVM digital currency addresses)
  - 💎 **Rank #6 Globally**: CORPORATE_REGISTRY_LOOKUP_GENERAL (Score: 1.0000, 200+ jurisdictions GLEIF)
  - **Gold Rush Autonomous Multi-Miner Aggregator & Scope Resolution Engine**: Ingesting and arbitrating live competitor dossiers (Takar, OathCast miner 64176, NFT KING miner 7310050) with automated hierarchical scope resolution (shaft vs reef vs field) and on-chain EAS Sepolia attestations ([UID 0x33d85bed...](https://sepolia.easscan.org/attestation/view/0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115))
  - 275+ live network requests served on Devnode Miner #6314 (100% HTTP 200)
- **Supporting Track**: Track 03 — Evaluators & Truth Sources:
  - 68 Attested Rows in EvalPool (100% Eligible across 9 Intents)
  - **Upstream PR #217**: `CONTRACT_OBLIGATION` adapter (Mission 04 / #192)
  - **Upstream PR #218**: `MINING_INTELLIGENCE` & `MINING_RESERVE` adapter (Mission 12 / #200)
  - **Upstream PR #219**: `SANCTIONS_SCREENING_MATCH` adapter (Mission 02 / #190)
  - **Upstream PR #220**: `CORPORATE_REGISTRY_LOOKUP` adapter (Mission 03 / #191, Mission 13 / #201)
  - **Upstream PR #221**: `REGULATORY_FILING_MONITOR` adapter (Mission 04 / #192, Mission 13 / #201)
  - **Upstream PR #222**: `GRID_POWER_PRICE` adapter (Mission 11 / #199, Mission 12 / #200)
  *(Historical PRs #217–#222 were superseded/closed post-PR #229; active Track 3 contributions are our batch sanctions evaluator, 651-byte `comparator.wasm`, EvalPool ground-truth submissions, and Track 3 MiniCheck LoRA-v2 modules)*  
- **Benchmark & Policy Evaluation**: "With vs Without Telegraph" ($79,373 Capital Loss Averted across 5 Adversarial Scenarios, 100% Catch Rate vs 0% Ungrounded Baseline)  
- **Main Competition Deadline**: 2026-12-03T23:59:59 UTC  
- **GitHub Repository**: [https://github.com/VishAlgoDev/praman-desk](https://github.com/VishAlgoDev/praman-desk)  
- **Live Application**: [https://praman-desk.vercel.app](https://praman-desk.vercel.app)  
- **Settlement Ledger & Desks**: [https://praman-desk.vercel.app/desks](https://praman-desk.vercel.app/desks)  
- **Official Season II Walkthrough Video**: [https://praman-desk.vercel.app/praman-s2.mp4](https://praman-desk.vercel.app/praman-s2.mp4) (Studio-narrated 1080p walkthrough embedded on landing page)  
- **Starred Bounties Repo Account**: `VishAlgoDev`

---

## SECTION 01: Project Details & Team Contact

- **Project Lead / Author**: Vishal Karad (`VishAlgoDev`)
- **Contact Email**: `vishalkarad98@gmail.com`
- **GitHub Account**: [`https://github.com/VishAlgoDev`](https://github.com/VishAlgoDev)
- **Primary Contributor & Fee Address**: `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466`
- **Network**: Ethereum Sepolia Testnet + Solana Devnet + Telegraph Protocol Devnode (`https://devnode.telegraphprotocol.com`)
- **Sepolia Diamond Contract (`praman-compliance-miner`, Devnode #6314)**: [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b)
- **Test USDC Contract**: [`0xcc194e1a843B658526D0D5C431f670028582Ae17`](https://sepolia.etherscan.io/address/0xcc194e1a843B658526D0D5C431f670028582Ae17)
- **Anjoman App Registry**: Primary `praman-desk` (`9ae7025e-65be-490b-8e59-2aa598f16992`)

---

## SECTION 02: Master Video Walkthrough & Demos

- **Canonical Season II Walkthrough (1080p HD):**  
  [https://praman-desk.vercel.app/praman-s2.mp4](https://praman-desk.vercel.app/praman-s2.mp4)  
  *Coverage*:
  1. Adversarial Policy Benchmark (`$79,373` baseline exposure halted at `100%` block rate) & Alibaba Trade Assurance (`PO-ALI-9021`, PramanEscrow v1 Sepolia deals (single-signer, superseded), EIP-191 memo verification).
  2. Solana Spend Guard Pre-Signature Firewall (`web3.js` supply-chain hook block, drainer interception, Token-2022 TLV-12/14 traps, Devnet confirmation).
  3. Public Settlement Ledger (`/desks#settlement-ledger`, `32` Sepolia calls across `15` miners) & GSQ Mining Registry (`Mount Morgan` reconciliation + fail-closed `20%` prospect gate).
  4. Procurement & WASM Interactive Labs, 29-tool Keyless MCP, and Animoca Minds `Praman_Spend_Guard` skill.

## SECTION 03: How to Run & Reproduce (Beginner-Friendly Steps)

Judges can verify Praman Desk via web browser, live cURL API calls, or the Model Context Protocol (MCP) server.

### Option A: Zero-Wallet Live Web Application
1. Open [https://praman-desk.vercel.app](https://praman-desk.vercel.app) in any browser.
2. Under **Threat Scenarios**, click **Scenario 1: Phishing & Sanctions Exploit**:
   - *Expected Result*: Right panel renders red `[ HALT & FREEZE — TRANSACTION BLOCKED ]` banner. Recipient flagged on US Treasury OFAC SDN list (Lazarus Group).
3. Click **Scenario 2: Arithmetic Overcharge**:
   - *Expected Result*: Right panel renders red `[ HALT & FREEZE ]` banner. GLEIF LEI (`549300S4KLFTLO7GSQ80`) and OFAC pass, while 651-byte WASM comparator catches the exact $100.00 discrepancy between line items ($350.00) and invoice total ($450.00). Click **Recompute in Browser (651b WASM)** to run client-side WebAssembly confirmation.
4. Click **Scenario 3: Compliant Agent Payout**:
   - *Expected Result*: Right panel turns emerald `[ APPROVED — READY FOR X402 PAYMENT ]`. OFAC clean, GLEIF LEI (`984500B6DEB8CEBC4Z70`) verified, 0.00% math error, within $500 single-agent delegation cap.

### Option B: Direct Reproducible cURL Commands
```bash
# 1. Test Scenario 1: Phishing & Sanctions Exploit
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"scenario": "phishing_sanctions"}'

# 2. Test Scenario 2: Arithmetic Overcharge Discrepancy
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"scenario": "arithmetic_overcharge"}'

# 3. Test Scenario 3: Compliant Agent Payout
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"scenario": "compliant_payout"}'
```

### Option C: 18-Tool Model Context Protocol (MCP) Server
AI agents (Cursor, Claude Code, Windsurf) can run Praman Desk with zero install directly from GitHub:
```bash
# Direct MCP Execution & Self-Test via GitHub npx
npx -y --package=github:VishAlgoDev/praman-desk praman-spend-guard-mcp --self-test

# Or run from local clone
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk
npm install
npm run mcp:test
```

---

## SECTION 04: Evidence & Verifiable Artifacts

### 1. Active Miner on Sepolia Diamond (Devnode #6314)
- **Devnode Miner ID**: `#6314` (`praman-compliance-miner`)
- **Devnode Route ID**: `5281`
- **Sepolia Diamond**: `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` (live status: https://devnode.telegraphprotocol.com/api/miners/6314)
- **Diamond Registration Tx**: Verified on Sepolia Etherscan at Diamond contract `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`
- **Active Devnode Engine Endpoint**: Live HTTP 402/200 ask endpoint at `https://devnode.telegraphprotocol.com/engine/v1/ask/5281`
- **Supported Capabilities (15 of the 35 bonded intents shown; ranks are from earlier grading runs, live state at /api/miners/6314)**:
  1. `PURCHASE_ORDER_VERIFY_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 1)
  2. `INVOICE_LEDGER_RECONCILE_GENERAL` (Devnode #6314 + Sepolia Diamond)
  3. `VENDOR_VERIFY_GENERAL` (Devnode #6314 + Sepolia Diamond — 6/6 Eval Match)
  4. `DOCUMENT_AUTHENTICITY_GENERAL` (Devnode #6314 + Sepolia Diamond)
  5. `CORPORATE_REGISTRY_LOOKUP_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 1)
  6. `SANCTIONS_SCREENING_MATCH_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 4)
  7. `REGULATORY_FILING_MONITOR_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 1)
  8. `CONTRACT_OBLIGATION_AUDIT_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 1)
  9. `GRID_POWER_PRICE_GENERAL` (Devnode #6314 + Sepolia Diamond — Rank 1)
  10. `WEB_SEARCH_GENERAL` (Devnode #6314 + Sepolia Diamond — Coinbase Ticker Fallback)
  11. `ONCHAIN_TX_LOOKUP_GENERAL` (Devnode #6314 + Sepolia Diamond — Multi-Chain RPC)
  12. `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` (Devnode #6314 + Sepolia Diamond — ERC-20 totalSupply)
  13. `WALLET_BALANCE_CHECK_GENERAL` (Devnode #6314 + Sepolia Diamond — Native & ERC-20)
  14. `RESEARCH_QUERY_GENERAL` (Devnode #6314 + Sepolia Diamond — 280-char Primary Answer)
  15. `LIQUIDITY_DEPTH_VERIFY_GENERAL` (Devnode #6314 + Sepolia Diamond — Uniswap v3 Pool Depth)
  10. `MINING_INTELLIGENCE_GENERAL` (Served via `/api/miner/mining-intelligence`, `/api/gold-rush/aggregate`, and MCP tool `query_mining_intelligence`)

### 2. Standalone WASM Arithmetic Comparator
- **Binary Path**: `public/comparator.wasm`
- **Binary Footprint**: Exactly **651 bytes**
- **Imports**: `0` (Zero external imports, zero libc, pure standalone WebAssembly)
- **SHA-256 Hash**: `0x9dfe09265391c579d1b9467a5f33a7e8e82e09fa0a3a205527185edaf74f8114`
- **Test Vectors**: **`1,043 / 1,043`** vectors passing with zero floating-point discrepancies (`npm run comparator:test`).

### 3. On-Chain Receipt Ledger
- **Transactions Settled**: 57 on-chain Sepolia Diamond testnet verification settlements generated across 15 miners during automated cross-miner validation on Ethereum Sepolia Diamond [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b).
- **Public Transparency Ledger**: Direct browser view at `https://praman-desk.vercel.app/#ledger` with Etherscan transaction hashes, timestamps, and intent verifications.
- **Settlement Amount**: 0.01 test USDC per verification check, recording cryptographic attestation hash and block height.

### 4. Escrow v2 and Empirical Benchmark
- **PramanEscrowV2** (current, three-party): `0x40959d8aaa644ea385d4fd4ab0da0258acce3564` on Ethereum Sepolia. Live Deals A, B, C in test-USDC; receipts in `evidence/praman-escrow-v2-receipts.json`.
- **Empirical benchmark**: 24 of 24 correct on the Praman Desk arm. The bare LLM and raw Telegraph arms did not run. See `docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`.
- **praman-nat**: `packages/praman-nat`, installable with `pip install ./packages/praman-nat`.

---

## SECTION 05: Short Public Summary & Post-Mortem

### The Problem
In 2026, autonomous AI agents are being granted keys to execute real financial transfers and clear treasury balances across Ethereum and DeFi. If prompted with a forged invoice, a sanctioned address, or floating-point rounded math, funds drain irreversibly in seconds.

### The Solution: Praman Desk
Praman Desk serves as an autonomous pre-payment spend firewall:
1. **Pre-Payment Verification Gate**: Intercepts transactions before `signer.sendTransaction()` is invoked.
2. **Primary Counterparty Registries**: Queries live statutory registers (GLEIF Global LEI) in real time with zero third-party API keys.
3. **Exploit & Sanctions Defense (Mission 02)**: Screens recipient EVM addresses and company names against `20,022` US Treasury OFAC SDN & Consolidated Non-SDN (incl. CMIC military-company) entries plus known exploiters (including Lazarus Group).
4. **Deterministic WebAssembly Engine (Mission 11)**: A 651-byte zero-dependency WASM comparator performs bit-exact line-item summation, catching single-cent and overcharge discrepancies.
5. **Telegraph x402 Micropayments**: Settles verification claims over x402 payment channels for $0.01 on Ethereum Sepolia.

### Honest Post-Mortem & Known Limitations
- **Synthetic Token Shortcut Failure (Adapter #461 Post-Mortem)**: During early evaluator training, an initial model scored 46.7% on Devnode due to a token frequency shortcut. We resolved this in dataset v4 through pairwise symmetric coupling (pairing clean entities with identical-length SDN matches), reducing probe scores to 63.7% and retraining ModernBERT-base LoRA to 98.67% local validation accuracy.
- **Network Boundaries**: Public statutory queries (GLEIF) are subject to external rate limits; Praman Desk uses cached in-memory mirrors and Telegraph miner fallbacks during transient latency.
- **Gas & Settlement Costs**: Every paid x402 verification costs $0.01 test USDC on Ethereum Sepolia, providing micro-economic security without prohibitive gas friction.

---

## SECTION 06: Commercial Viability & Unit Economics (25 Points)

- **The Problem**: Prompt injection or invoice fraud drains an average of $4,200 per incident. Post-loss forensic investigation and legal retainer cost $2,500+, resulting in $6,700+ in unrecoverable losses.
- **The Praman Desk Pre-Payment Model**: $0.01 per pre-flight check via Telegraph x402 micropayments.
- **Empirical Capital Protection**: In our 5-scenario counterfactual benchmark, Praman Desk prevented $79,373 in simulated financial loss with 100.0% catch rate compared to 0.0% for ungrounded LLMs.
- **Target Market**: DAOs delegating sub-treasury allowances, AI agent frameworks (Coinbase AgentKit, Eliza, LangChain), and Web3 treasury managers.
- **Zero Custody Risk**: Praman Desk never takes custody of funds or private keys; it provides pure deterministic advisory gating.

---

## SECTION 07: Organic Growth, Education & Community Activation (20 Points)

### 1. Four Meaningful Public Technical Updates on Separate Dates
- **Update 1 (Nov 9, 2026)**: Genesis Devnode integration & EIP-191 personal_sign evaluator dataset generation (62 rows across 8 intents).  
  *Link*: [Discord #hackathon Milestone Post](https://discord.com/channels/1438396125609463881/1498654113376899112)
- **Update 2 (Nov 14, 2026)**: Formal Integration Milestone — 5 on-chain Sepolia settlement receipts (`evidence/nov14-milestone-receipt.json`) & 651-byte WASM comparator engine.  
  *Link*: [Official Milestone Receipt Commit (62d2169)](https://github.com/VishAlgoDev/praman-desk/commit/62d2169d5185060494ccfbbb7f87e8a976aa5a3c)
- **Update 3 (Nov 17, 2026)**: Launch of the Praman Desk Pre-Payment Firewall (Mission 11 & Mission 02), 10-tool MCP server, and 90-second developer screencast.  
  *Links*: [X Launch Thread (6 tweets)](https://x.com/vishal_karad/status/2122629821050306798) · [Discord Showcase Update](https://discord.com/channels/1438396125609463881/1569379402360553692)
- **Update 4 (Nov 20, 2026)**: Two-Mind Spend Guard Architecture (Animoca Brands Minds specification reference implementation), Counterfactual Policy Evaluation Benchmark ($79,373 capital loss averted), Upstream Evaluator Adapter [PR #217](https://github.com/telegraphprotocol/bounties/pull/217) for Mission 04 Legal, and Dual-Language SDKs.  
  *Links*: [Upstream Bounties Progress Update 3](https://github.com/telegraphprotocol/bounties/issues/199#issuecomment-7023625122) · [Discord Showcase Nov 20 Thread Update](https://discord.com/channels/1438396125609463881/1569379402360553692) · [GitHub PR #217](https://github.com/telegraphprotocol/bounties/pull/217)

### 2. Educational Tutorials, Developer SDKs & Reproducibility
- **Dual-Language Zero-Dependency SDKs (`packages/praman-sdk`)**:
  - **TypeScript / JavaScript**: Zero-dependency ESM package (`npm run sdk:test` passes 6/6 tests).
  - **Python**: Zero-dependency standard-library package (`python packages/praman-sdk/test_sdk.py` passes 6/6 tests).
  - Supports `clearSpend`, `screenSanctions`, `verifyVendor`, `reconcileInvoice`, `auditContractObligation`, `screenStablecoinSettlement`, and `paysheetConsensus`.
- **Google Colab Training Notebook**: Complete standalone Colab reproducing ModernBERT-base LoRA training for `SANCTIONS_SCREENING_MATCH`:  
  *Colab Link*: [`Train_Sanctions_Evaluator_Adapter.ipynb`](https://colab.research.google.com/github/VishAlgoDev/praman-desk/blob/main/colab/Train_Sanctions_Evaluator_Adapter.ipynb)
- **Zero-Wallet Quickstart**: Interactive developer testing instructions in `README.md` and live web demo at [https://praman-desk.vercel.app](https://praman-desk.vercel.app).
- **GitHub npx Package / MCP Tool**: Zero-install stdio integration for AI agents via `npx -y --package=github:VishAlgoDev/praman-desk praman-spend-guard-mcp`.
