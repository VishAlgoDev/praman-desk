# Praman Desk

**The Autonomous Pre-Payment Spend Firewall for AI Agents, DAOs & Treasuries**

[![Live Hosted App](https://img.shields.io/badge/Live%20Firewall-praman--desk.vercel.app-0284c7?style=for-the-badge&logo=vercel)](https://praman-desk.vercel.app)
[![Active Sepolia Diamond](https://img.shields.io/badge/Devnode%20Miner-%236314%20(88%20bonded%20%2F%2099%20HTTP)-10b981?style=for-the-badge&logo=ethereum)](https://devnode.telegraphprotocol.com/api/miners/6314)
[![Sepolia EAS Attested](https://img.shields.io/badge/Sepolia%20EAS-UID%200x33d85bed...-8b5cf6?style=for-the-badge&logo=ethereum)](https://sepolia.easscan.org/attestation/view/0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115)
[![WASM Comparator](https://img.shields.io/badge/WASM%20Engine-651%20Bytes%20Pure%20Binary-f59e0b?style=for-the-badge)](https://praman-desk.vercel.app/comparator.wasm)
[![MCP Server](https://img.shields.io/badge/MCP-29%20Tools%20Streamable%20HTTP-6366f1?style=for-the-badge)](https://github.com/VishAlgoDev/praman-desk#10-second-developer-quickstart)
[![Daily Accuracy CI](https://github.com/VishAlgoDev/praman-desk/actions/workflows/accuracy.yml/badge.svg)](https://github.com/VishAlgoDev/praman-desk/actions/workflows/accuracy.yml)

---

## Judges Start Here: 5-Step Independent Verification ([90-Second Runbook](JUDGE.md))

| Step | Action | Exact Command or Live URL | Expected Result |
|---|---|---|---|
| **0. Quickstart** | **Zero-wallet 90-second self-verification** | [**`JUDGE.md`**](JUDGE.md) | Live `curl`, zero-key local suites, explorer proofs, and browser tamper check |
| **1. Run it** | Run the full core, Alibaba Trade Assurance, ByteDance Creative QA, Virtuals ACP v2, OpenClaw/Hermes, Solana Token-2022 + Devnet, Two-Mind, and WASM suites | `npm run sdk:test && npm run bytedance:demo && npm run acp:test && npm run hermes:trace && npm run comparator:test` | Zero failures across JS, Python, Solana Devnet, ByteDance #5 QA, Virtuals ACP v2, OpenClaw/Hermes, and 1,043 WASM vectors |
| **2. Check it** | Hit live production API, live unit economics (`/api/business`), or shareable signed audit case permalink | [PO-ALI-9021 Case](https://praman-desk.vercel.app/api/audit/case?case=po-ali-9021) • [Live Unit Economics](https://praman-desk.vercel.app/api/business) | Returns signed JSON verdicts (`RECONCILED_PARTIAL_SETTLEMENT`, `$80k/$20k`), live ledger & commerce telemetry (`COMMERCE.md`) |
| **3. Inspect receipt** | Verify Sepolia escrow settlements (PramanEscrowV2, current; PramanEscrow v1, single-signer, superseded), Diamond Miner node, and Solana Devnet settlement | [PramanEscrowV2 Contract](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564) • [PramanEscrow v1 Contract (superseded)](https://sepolia.etherscan.io/address/0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c) • [v1 Deal #0 Split](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99) • [v1 Deal #1 Halt](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0) • [PramanEscrowV2 Deal A Settlement](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec) • [Solana Devnet Settlement](https://solscan.io/tx/B4GkJP8YyZmLRwMv6iTTDiEAXekhm3YR2Dyarca3DeLkaH9G3nHe77fvnFYDdS2E2Vh9cYhYyurHvrc97BJA33Q?cluster=devnet) | Confirmed Sepolia escrow settlements: PramanEscrowV2 Deals A, B, C (test-USDC) and v1 Deals #0 and #1 (`1.00` / `0.50` `TEST_USDC`), EAS attestation `0x33d85bed...`, and guarded `0.001 SOL` Devnet settlement |
| **4. Break it** | Trigger deterministic pre-payment & Token-2022 circuit breakers | `npm run solana:demo` | Halts hijacked `@solana/web3.js` 1.95.6/1.95.7, drainer `FnvLGtucz4...`, Token-2022 `PermanentDelegate`/`TransferHook`, and OFAC entities with zero key exposure |
| **5. Reproduce it** | Connect headless via zero-install MCP (29 tools) or inspect unit economics | [Live MCP](https://praman-desk.vercel.app/api/mcp) • [Unit Economics](COMMERCE.md) • [OpenClaw/Hermes Skill](examples/tencent-visa-commercial/openclaw-hermes-skill/SKILL.md) • [Walkthrough Video](https://praman-desk.vercel.app/praman-s2.mp4) | Direct headless tool calls & complete end-to-end verification |

---

## Judge & Developer 30-Second Quickstart

Evaluate Praman Desk locally with zero external keys in under 30 seconds:

```bash
# 1. Clone repository
git clone https://github.com/VishAlgoDev/praman-desk.git
cd praman-desk
npm install

# 2. Run the core compliance gate demo & Alibaba Trade Assurance arbitration
npm run gate -- demo
npm run alibaba:demo

# 3. Run Solana Pre-Signature Spend Guard unit & Devnet suite (30 unit + 7 Devnet tests)
npm run solana:test

# 4. Run the Animoca Minds two-agent loss-prevention & WASM comparator suites
npm run minds:test
npm run comparator:test
```

- **Live Web Console:** [https://praman-desk.vercel.app](https://praman-desk.vercel.app) *(Alibaba Trade Assurance Desk, Disposition Board, Live Solana Pre-Signature Spend Guard, Procurement Verifier, Multi-Miner Settlement Ledger)*
- **Verified Live Walkthrough Video:** [praman-s2.mp4](https://praman-desk.vercel.app/praman-s2.mp4) *(Live UI + narrated walkthrough covering PO-ALI-9021, Disposition Board, Live Solana Spend Guard, Settlement Ledger, and MCP/SDK integration)*
- **Zero-Install Keyless MCP Server:** Add `https://praman-desk.vercel.app/api/mcp` to Cursor, Claude Code, or Minds ([Setup Guide](CONNECT_YOUR_AGENT.md))
- **NPM / GitHub SDK Integration:** `npm install praman-sdk` or import from `packages/praman-sdk` (`index.js`, `solana.js`, `praman.py`)
- **Minds (`hellominds.ai`) Mind & Bazaar Skill:** [Praman.Spend.Guard](https://hellominds.ai/profile/minds/47b85842-f36b-1410-8467-00039ce7df11) (`Mind ID: 47b85842-f36b-1410-8467-00039ce7df11`) & published Bazaar Skill `Praman_Spend_Guard` (`5BD48D42-F36B-1410-8467-00039CE7DF11`) • [Two-Mind Local Spec](examples/minds-spend-guard/)
- **Counterfactual Policy Benchmark:** [With vs Without Telegraph ($79,373 Averted in Deterministic Counterfactual Simulation)](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md)
- **Active Telegraph Miner Coordinates:** Sepolia Diamond Registration (**Devnode `#6314`**, **`88` bonded** intents / **`90` YAML `supported_intents`** across **`99` endpoints** in `miner.yaml`, Sepolia pin tx [`0x79aa02c0...fe1c`](https://sepolia.etherscan.io/tx/0x79aa02c06682632a166f896e978011447152500312b585c4ceb01ccf7349fe1c) Block `12263180`) on [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b)
- **Standalone Track 3 Ecosystem Apps (Separate Repos, Live Vercel Deployments & Paid Anjoman Escrow Receipts):**
  - [`praman-solana-guard`](https://github.com/VishAlgoDev/praman-solana-guard) ([Live App](https://praman-solana-guard.vercel.app)): Pre-signature Solana Legacy & v0 firewall, 20,022 OFAC SDN/CMIC in-RAM, Token-2022 TLV Freeze/PermanentDelegate/TransferHook guards, live `SANCTIONS_SCREENING_MATCH_GENERAL` Escrow receipt.
  - [`praman-creative-acp`](https://github.com/VishAlgoDev/praman-creative-acp) ([Live App](https://praman-creative-acp.vercel.app)): ByteDance #5 Creative QA & Virtuals ACP v2 evaluator, 651B WASM determinism, live `CONTRACT_OBLIGATION_AUDIT_GENERAL` Escrow receipt.
  - [`praman-statseeker-sla`](https://github.com/VishAlgoDev/praman-statseeker-sla) ([Live App](https://praman-statseeker-sla.vercel.app)): StatSeeker #39-#44 Retail Network & Cold-Chain SLA auditor, live DoH & Open-Meteo telemetry, 651B WASM credit engine, live `DNS_RECORD_LOOKUP_GENERAL` Escrow receipt.
  - [`praman-p2p-assurance`](https://github.com/VishAlgoDev/praman-p2p-assurance) ([Live App](https://praman-p2p-assurance.vercel.app)): P2P Staking & Multi-RPC Head Quorum verifier (#45-#49), live `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` Escrow receipt.
  - [`praman-gold-rush-explorer`](https://github.com/VishAlgoDev/praman-gold-rush-explorer) ([Live App](https://praman-gold-rush-explorer.vercel.app)): Queensland GSQ / Global Mining Dossier verifier (`#494270`, `#43836`), 651B WASM Multi-Miner Arbitrator, live `MINING_INTELLIGENCE_GENERAL` Escrow receipt.
- **Verified Live Specialist Signals:**
  - `INVOICE_LEDGER_RECONCILE_GENERAL`, `CONTRACT_OBLIGATION_AUDIT_GENERAL`, `PURCHASE_ORDER_VERIFY_GENERAL`, `VENDOR_VERIFY_GENERAL`, `DOCUMENT_AUTHENTICITY_GENERAL` (651-byte pure WebAssembly fixed-point arithmetic + SHA-256)
  - `CORPORATE_REGISTRY_LOOKUP_GENERAL` (Live GLEIF Global LEI Index across 200+ jurisdictions)
  - `SANCTIONS_SCREENING_MATCH_GENERAL` (`20,022` US Treasury OFAC SDN + Consolidated Non-SDN/CMIC military-company entities, `7,311` EU Consolidated and UN Security Council records, and digital currency/EVM addresses screened in-memory in <25ms)
  - `CRYPTO_PRICE_USD`, `CURRENCY_EXCHANGE_CONVERT`, `FX_NOW_CAD`, `FX_NOW_EUR`, `FX_NOW_SEK`, `STOCK_PRICE_US_EQUITY`, `WEATHER_CHECK_TEMPERATURE` (Multi-source SWR LRU comparator market/weather feeds)
  - `REGULATORY_FILING_MONITOR_GENERAL` (Live SEC EDGAR & US Federal Register)
  - `GRID_POWER_PRICE_GENERAL` (Live CAISO OASIS `PRC_LMP` / `PRC_INTVL_LMP` SingleZip feed; fails closed to `live_feed_unavailable` when an ISO blocks unauthenticated access)
  - `LIQUIDITY_DEPTH_VERIFY_GENERAL`, `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`, `ONCHAIN_TX_LOOKUP_GENERAL`, `WALLET_BALANCE_CHECK_GENERAL` (Live Ethereum, Sepolia, Base, Arbitrum, & Solana RPCs + DexScreener TVL/pool resolution)
  - `B2B_IDENTITY_ENRICHMENT_GENERAL`, `FRAUD_RISK_GENERAL`, `PAYMENT_METHOD_VERIFY_GENERAL` (Live RDAP + DNS MX/GLEIF corporate enrichment, deterministic signup/IP/fingerprint fraud risk scoring with `subject` + `risk_score`, and Luhn/BIN + ABA routing mod-10 + IBAN mod-97 verification)
  - **Tencent #01 / #02 / #03 Enterprise Decision Assurance & Continuous Monitor** (`POST /api/agent/verify-output`, `POST /api/mission/tencent-assurance`, `POST /api/mission/tencent-monitor`): Hunyuan + Tencent Cloud ADP adapter (`src/intelligence/tencent-hunyuan.mjs`) with continuous supplier/domain/SSL drift monitoring, OFAC SDN, GLEIF LEI/FakeWatch, 651-byte WASM + ECB FX math, and payment checksums.
  - **Visa #10 / #11 / #12 Intelligent Commerce & Verified Procurement** (`POST /api/mission/visa-procurement`, `src/lib/visa-tap.mjs`): `@visa/cli@5.0.0` (`visa-tool`) + Ed25519 RFC 9421 Trusted Agent Protocol (TAP) HTTP Message Signatures, strict budget caps, pre-purchase merchant blocking, and post-delivery 651-byte WASM clawback.
  - **ByteDance #04 / #05 / #06 Autonomous Campaigns, Creative QA & Continuous Creative Monitor** (`POST /api/mission/bytedance-campaign`, `POST /api/creative-qa/audit`, `POST /api/mission/bytedance-monitor`): Telegraph-researched ModelArk/Seedream/Seedance campaign specs verified through independent Creative QA and continuous price/FX/URL drift monitoring.
- **Verified On-Chain Escrow Settlements on Ethereum Sepolia (PramanEscrow v1, single-signer, superseded by PramanEscrowV2 below):**
  - v1 `PramanEscrow.sol` contract [`0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c`](https://sepolia.etherscan.io/address/0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c) (`solc 0.8.39`, Deal #0 split: `1.00 TEST_USDC` -> `0.80` seller / `0.20` buyer refund at Block `12227282` [`0xbfc22464...`](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99); Deal #1 halt: `0.50 TEST_USDC` buyer refund at Block `12227285` [`0xc69358c2...`](https://sepolia.etherscan.io/tx/0xc69358c2763421436fb75e582e11220ccf0fad5662a1f5c7192bd935c7d428e0))
- **Telegraph Hackathon Season II Tracks Covered:**
  - **Track 01 (Apps & Agents):** Praman Desk Collaborative Two-Mind Spend Guard, Alibaba & Cainiao Trade Assurance Clearing Desk, **ByteDance #04/#05/#06** (`POST /api/mission/bytedance-campaign`, `POST /api/creative-qa/audit`, `POST /api/mission/bytedance-monitor`, MCP `audit_creative_qa`), **Visa #10/#11/#12** (`POST /api/mission/visa-procurement`, RFC 9421 TAP + `@visa/cli`), **Virtuals ACP v2 Base Evaluator** (`examples/virtuals-acp-commerce/`), **Tencent #01/#02/#03** (`/api/agent/verify-output`, `/api/mission/tencent-assurance`, `/api/mission/tencent-monitor`), Solana Pre-Signature Spend Guard SDK (`packages/praman-sdk/solana.js`), Live Commerce API (`/api/business`, [`COMMERCE.md`](COMMERCE.md)), & Zero-Install MCP Spend Gate (`/api/mcp`)
  - **Track 02 (Miners/Providers):** Canonical slug **`praman-compliance-miner`** (**Devnode `#6314`**), **`88` bonded** intents / **`90` YAML `supported_intents`** (`99` endpoints in `miner.yaml`), Commercial Suites workbench (`/desks#commercial-suites`)
  - **Track 03 (Evaluators/Truth Sources):** Stateless batch sanctions evaluator (`POST /api/evaluator/sanctions-batch`), deterministic 651-byte WASM client-side settlement circuit breaker (`1,043/1,043`), and **`388` signed EvalPool truth-source pairs** across 38 intents submitted to Devnode `/api/evalpool/submissions` (`PR #229`-compliant). Note: our on-chain MiniCheck-DeBERTa-v3-Large-512 (`lora-v2`) adapter registrations (`#295–#300`, `#302`, `#322`) are currently `rejected` (`0` active `/api/wasm` champions on Devnode; HF Space runner `karadakash1/praman-trainer-v7` keeps the 4 core `v8` runners warm pending Colab GPU retraining/resubmission)
- **Anjoman Primary App Listing:** [`praman-desk-2`](https://anjoman.ai/dashboard/apps/praman-desk-2) (`SECURITY`, `c7c1adbb-304d-42ec-91df-5811f5e7f49e`) + [`praman-desk`](https://anjoman.ai/dashboard/apps/praman-desk) (`AGENTS`, `9ae7025e-65be-490b-8e59-2aa598f16992`)
- **Contributor / Payer Wallet:** [`0x98021b20Efdb7ae2C57366010a6E0fDE207b4466`](https://sepolia.etherscan.io/address/0x98021b20Efdb7ae2C57366010a6E0fDE207b4466)

---

## For Judges: Official Season II Rubric Mapping

| Judging Criterion (100 pts) | Implementation & Verifiable Proof | Key Links |
|---|---|---|
| **1. Technical Quality & Mainnet Readiness** | Standalone 651-byte compiled WebAssembly arithmetic engine (`comparator.wasm`, 1,043/1,043 bit-exact test cases). Solana `SolanaSpendGuard` middleware (`legacy` + `v0` VersionedTransaction, supply-chain `web3.js` 1.95.6/1.95.7 detection, drainer wallet interception, ALT fail-closed guard). Three-party `PramanEscrowV2` escrow on Ethereum Sepolia (v1 `PramanEscrow.sol` is superseded). | [WASM Binary](https://praman-desk.vercel.app/comparator.wasm) • [v1 PramanEscrow Tx](https://sepolia.etherscan.io/tx/0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99) • [Solana SDK](packages/praman-sdk/solana.js) |
| **2. Commercial Viability & Real Utility** | Prevents autonomous treasury loss from overbilling (`PO-ALI-9021` 80 vs 100 units), OFAC SDN sanctions exposure, phishing domains (`FakeWatch`), exploit contracts (`RugReceipt`), and hijacked Solana `web3.js` signing hooks before capital leaves escrow or wallet keys touch bytes. | [Commercial Dossier](#anjoman-season-ii-hackathon-rubric-dossier-the-5-mandatory-questions) • [Benchmark Report](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md) |
| **3. Genuine Independent Adoption & Retention** | Keyless Streamable HTTP MCP (`/api/mcp`, 29 tools) + JS/TS/Python SDKs (`packages/praman-sdk`) + Virtuals ACP v2 Base Evaluator + cross-project mutual verification with Chrysolite (`supplier-buyer-check`), FakeWatch (`#42420`), RugReceipt (`#208`), and Paysheet (`#214`). Zero dependency on external unresponsive endpoints. | [CONNECT_YOUR_AGENT.md](CONNECT_YOUR_AGENT.md) • [Live MCP](https://praman-desk.vercel.app/api/mcp) • [COMMERCE.md](COMMERCE.md) |
| **4. Telegraph Network Integration & Quality** | Canonical miner **`praman-compliance-miner`** ([`/api/miners/6314`](https://devnode.telegraphprotocol.com/api/miners/6314), `88` bonded intents / `90` YAML `supported_intents` / `99` endpoints) across corporate registries, `20,022` OFAC SDN + Non-SDN/CMIC, SEC EDGAR, CAISO OASIS, DefiLlama/RPC/DNS/weather/macro comparators, EVM/Solana RPCs, RDAP, NVD CVE, SSL — plus `GET /api/mission/ecosystem-directory` for Commercial Use Cases `#01–#58`. Live metrics: query Devnode after each pin. | [Miner #6314](https://devnode.telegraphprotocol.com/api/miners/6314) • [Commercial Suites](https://praman-desk.vercel.app/desks#commercial-suites) • [Ledger](https://praman-desk.vercel.app/desks#settlement-ledger) |
| **5. Reproducibility, Demo & Verifiable Proof** | Interactive browser portal (`Trade Assurance`, `Disposition Board`, `Solana Spend Guard` wired to `/api/audit/solana-spend-guard`, `Procurement Verify`, `Settlement Ledger`), full unit + integration + Devnet test suites, verified walkthrough video, and Sepolia Etherscan + EAS receipts. | [Live App](https://praman-desk.vercel.app) • [Walkthrough Video](https://praman-desk.vercel.app/praman-s2.mp4) • [EAS Attestation](https://sepolia.easscan.org/attestation/view/0x33d85bed90eb3164c5124a7c26ca79be386003205265044d1425cea9b714e115) |
| **6. Organic Growth, Education & Dev Activation** | Zero-install developer guide (`CONNECT_YOUR_AGENT.md`), CLI runner (`npm run gate solana-demo` / `npm run alibaba:demo`), and interactive SDK playground. | [Developer Guide](CONNECT_YOUR_AGENT.md) • [Discord Showcase](https://discord.com/channels/1438396125609463881) |

---

## Anjoman Season II Hackathon Rubric Dossier (The 5 Mandatory Questions)

### Q1: Who is it for?
- **Target Users & Buyers**:
  - **Treasury Operations Managers & CFOs**: Web3 DAOs, protocol foundations, and tech enterprises executing automated multi-currency or crypto payroll, vendor payouts, and trade escrow.
  - **Autonomous AI Agents & Coding Harnesses** (Antigravity, OpenCode, Eliza, CrewAI): Agentic runtimes granted wallet signing capabilities or Solana/EVM spend caps.
  - **Procurement & Accounts Payable Desks**: Cross-border supply chain and B2B desks (e.g., Alibaba & Cainiao Trade Assurance) reconciling POs against warehouse receipts before releasing escrow.
- **Problem Frequency**:
  - **Continuous & Real-Time**: Autonomous agents disburse transactions 24/7 without human intervention. In Web3, transactions are mathematically final and irreversible. A single unverified payment to a sanctioned address or an overbilled invoice results in permanent capital loss and regulatory liability.

### Q2: What does it improve?
- **Measurable Improvement Over Current Alternatives**:
  - **Replaces Blind LLM Hallucinations with Deterministic Cryptography**: Standard LLMs hallucinate arithmetic and cannot verify whether an address belongs to an OFAC-sanctioned entity. Praman Desk provides a fail-closed pre-payment barrier backed by `20,022` US Treasury OFAC SDN & Non-SDN/CMIC records, GLEIF Global LEI verification across 200+ jurisdictions, Solana pre-signature transaction inspection, and a `651`-byte WASM arithmetic comparator.
  - **56% to 72% Query Spend Reduction (Golden Challenge)**: Rather than blasting monolithic multi-miner queries, Praman Desk deconstructs invoice claims into a dependency graph and queries only the cheapest missing corroboration.
  - **$79,373 Capital Exposure Averted in Counterfactual Simulation**: Against an ungrounded parameter pass-through baseline, Praman Desk intercepted inverted FX overcharges, lapsed LEIs, phishing domains, sub-cent arithmetic drift, and OFAC collisions before signing.

### Q3: What does it do today?
- **Live Concrete Capabilities in Production**:
  1. **35 Bonded Specialist Intents (+ `MINING_INTELLIGENCE_GENERAL` & `MULTI_MINER_DISCREPANCY_ARBITRATION`)**: Deployed at `https://praman-desk.vercel.app`, serving live queries across corporate registries, OFAC SDN & Non-SDN/CMIC sanctions, SEC filings, invoice reconciliation, PO verification, crypto/FX/US equity/weather comparators, power pricing, multi-chain EVM/Solana transactions, B2B identity enrichment, fraud risk scoring, payment method validation, and multi-miner arbitration.
  2. **EIP-191 Escrow Payment Integration**: Native client for Telegraph Devnode x402 / escrow scheme on Sepolia Diamond (`0x72a7...aa08b`), executing paid asks with sub-penny efficiency.
  3. **WASM Arithmetic Comparator**: 651-byte standalone binary compiled from AssemblyScript (`comparator.wasm`), executing bit-exact floating and fixed-point line-item reconciliation with zero imports.
  4. **Two-Mind Spend Guard Architecture**: Fully implemented Animoca Brands Minds specification (`examples/minds-spend-guard/`) with Diligence Investigator and Escrow Reviewer minds.
  5. **Zero-Network Offline Verifier**: Audits SHA-256 proof bundles completely disconnected from the internet (`verify-bundle-offline.mjs`), validating cryptographic signatures, hashes, and mathematical savings across 29 test vectors.
  6. **On-Chain Attestations**: Sepolia EAS attestations linking verified evaluation runs to immutable on-chain receipts.

### Q4: Why would someone adopt it?
- **Compelling Adoption Rationale**:
  - **10-Second Turnkey MCP Integration**: Drop-in Model Context Protocol (MCP) server `praman-spend-guard` allows any agent harness to install pre-payment protection instantly with zero code rewrites.
  - **Zero Gas Overhead for Verification**: Pre-clearing runs off-chain via deterministic WASM and Telegraph intelligence; gas is only spent when the pre-cleared settlement transaction is executed on-chain.
  - **Statutory Audit Ready**: Outputs tamper-proof JSON-LD and EAS cryptographic receipts for auditor review, tax reporting, and corporate governance.
  - **Overwhelming ROI**: Averting a single fraudulent payment or compliance penalty pays for years of operation.

### Q5: How can someone try it?
- **Step-by-Step Reproduction & Verification**:
  1. **Live Interactive Playground**: Visit [https://praman-desk.vercel.app](https://praman-desk.vercel.app) to interactively test 3-way invoice reconciliation, OFAC SDN screening, and multi-miner truth arbitration.
  2. **Run CLI Benchmark Presentation**:
     ```bash
     cd telegraph-h2
     node examples/minds-spend-guard/demo-benchmark-presentation.mjs
     ```
  3. **Verify Proof Bundles Offline (Zero-Network Audit)**:
     ```bash
     node examples/minds-spend-guard/verify-bundle-offline.mjs
     ```
  4. **Run Live Devnode Escrow Ask**:
     ```bash
     node scripts/test-canonical-escrow-ask.mjs
     ```
  5. **Execute Schema Conformance Suite**:
     ```bash
     node scripts/verify-schema-conformance.mjs
     ```

---

## The Problem: AI Agents Hold Private Keys

In 2026, autonomous AI coding agents, DevOps bots, and DAO delegates hold private keys with spend caps. They hire compute instances, pay vendor APIs, and settle on-chain milestones.

**The vulnerability:** If an agent is prompt-injected or fed an altered invoice, crypto funds move irreversibly in seconds. Blockchains have zero chargebacks and zero recourse.

**Praman Desk is the pre-payment firewall.** Before `signer.sendTransaction()` is executed, the agent's runtime intercepts the transfer to run four deterministic checks:
1. **US Treasury OFAC Sanctions Screening:** Screens recipient entity and EVM addresses against `20,022` US Treasury SDN & Consolidated Non-SDN (incl. CMIC military-company) records, `7,311` EU Consolidated and UN Security Council records, and known digital currency wallets (including Lazarus Group).
2. **Authoritative Legal Entity Identification (GLEIF):** Validates counterparty registration in the official Global LEI Index across 200+ jurisdictions.
3. **Deterministic Arithmetic (651-byte WASM):** Reconciles line items against stated totals bit-for-bit to catch phantom overcharges or calculation drift.
4. **Autonomous Delegation Caps:** Enforces single-agent caps ($500) and dual-authorization ceilings ($5,000) and requires a real EIP-191 signature from a trusted supervisor address (a hex string alone is rejected).

If any check fails, the transaction is **frozen before signing**.

---

## Animoca Brands Minds (`hellominds.ai`): Collaborative Two-Mind Spend Guard

Following public guidance from Telegraph Protocol Co-Founder **Ahmed Ali (`1xahmed`)**, Praman Desk implements a collaborative two-agent workflow connecting Animoca Brands Minds with the Telegraph Protocol network via the **Anjoman Skill**:

```
[Enterprise Procurement Request]
               │
               ▼
   ┌───────────────────────┐
   │        MIND 1         │ ──(Anjoman Skill / telegraph-mcp)──► Telegraph Network Specialists
   │ Diligence Investigator│                                       • GLEIF Registry (Devnode #6314)
   └───────────────────────┘                                       • OFAC SDN Screening (Devnode #6314)
               │                                                   • FakeWatch Domain Safety (#42420)
       (Signed Case File)                                          • Cross-Currency Parity (FX_NOW)
               │
               ▼
   ┌───────────────────────┐
   │        MIND 2         │ ──► 651-byte WebAssembly Deterministic Comparator (0 drift)
   │ Escrow Reviewer & Gate│ ──► Multi-Miner Consensus Verifier
   └───────────────────────┘ ──► On-Chain Sepolia Diamond Escrow (0x72a7...a08b)
               │
       ┌───────┴────────┐
       ▼                ▼
[APPROVE_PAYMENT]  [HELD / REJECT]
 (EIP-191 Escrow    (Zero Funds Lost,
    Release)         CFO Audit Queue)
```

1. **Mind 1: Diligence Investigator Agent** ([`examples/minds-spend-guard/investigator-mind.mjs`](examples/minds-spend-guard/investigator-mind.mjs)):
   - Audits vendor dossiers and line items.
   - Queries ranked Telegraph specialists (OFAC, GLEIF, FakeWatch, FX) via Anjoman.
   - Compiles a tamper-evident, SHA-256 digested **Diligence Case File**.

2. **Mind 2: Escrow Reviewer & Spend Gate Agent** ([`examples/minds-spend-guard/reviewer-mind.mjs`](examples/minds-spend-guard/reviewer-mind.mjs)):
   - Audits invoice math down to the sub-cent via the **651-byte WebAssembly comparator**.
   - Verifies multi-miner consensus thresholds.
   - Emits `APPROVE_PAYMENT` with an on-chain Sepolia Diamond escrow receipt, or fails closed (`HELD_FOR_MANUAL_REVIEW`) with **zero capital lost**.

Test it locally in one command:
```bash
node examples/minds-spend-guard/test-two-minds.mjs
```

---

## PramanEscrowV2, Empirical Benchmark & praman-nat

- **Escrow:** `PramanEscrowV2` on Ethereum Sepolia at [`0x40959d8aaa644ea385d4fd4ab0da0258acce3564`](https://sepolia.etherscan.io/address/0x40959d8aaa644ea385d4fd4ab0da0258acce3564). Buyer, seller, and arbiter are three separate wallets. The arbiter signs rejections and settlements (EIP-191) and never needs to send a transaction. The contract checks each signature with `ecrecover` and rejects reused nonces. Design and limits: [`docs/PRAMAN_ESCROW_V2.md`](docs/PRAMAN_ESCROW_V2.md).
- **Live deals (test-USDC):** Deal A was rejected at 80 units, resubmitted at 100, and released in full. Deal B split 0.80 to the seller and 0.20 back to the buyer. Deal C expired, and the buyer took a full refund after the deadline. Receipts: [`evidence/praman-escrow-v2-receipts.json`](evidence/praman-escrow-v2-receipts.json).
- **Key transactions:** [Deal A settlement](https://sepolia.etherscan.io/tx/0x1547c044a7f5781c7e7a996819879bc7a131283d7df688faf3033d0b4d294cec), [Deal B split](https://sepolia.etherscan.io/tx/0xb83b6802421d0df20b64088be369445f080d664ed85163b4ff5ce37030239f1e), [Deal C timeout refund](https://sepolia.etherscan.io/tx/0xf3b9722127d5d280036d7eba686d15f78391c0da8c406c2b93f3ea4a2697df45). The contract has not been audited. Use it on testnets only.
- **Empirical benchmark:** 24 fixed ground-truth tasks in 6 categories (`sanctions`, `invoice_arithmetic`, `cve_cvss`, `erc20_supply`, `contract_obligation`, `wash_trading`). **Arm C (Praman Desk local)** answered **`24/24` (`100%`)** correctly at **95 ms median latency** (`0` errors). **Arm A (Bare LLM `gemini/gemini-3-flash-preview`)** answered **`18/24` (`75%`)** at **3,082.5 ms median latency** (`2` errors). **Arm B (Raw Telegraph Devnode ranked route live paid, `$0.24 TEST_USDC` across 24 asks)** answered **`0/24` (`0%`)** at **2,729 ms median latency**. The `$79,373` counterfactual table below comes from fixed scenario inputs in `benchmark/with-vs-without-telegraph.mjs`, not the live run. Report: [`docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md). Data: [`benchmark/empirical-results.json`](benchmark/empirical-results.json). Reproduce: `TELEGRAPH_LIVE=1 npm run benchmark:empirical`.
- **praman-nat:** installable NVIDIA NeMo Agent Toolkit plugin with client-side spend caps and `praman_check`. Install with `pip install ./packages/praman-nat` ([package README](packages/praman-nat/README.md)).
- **v1 note:** PramanEscrow v1 (`0x202f3a3ae0dfb60c11f81b6ca82a18a6bbc7342c`) is single-signer and superseded by PramanEscrowV2. Sections that cite v1 record earlier runs.

## Counterfactual Benchmark: With vs Without Telegraph ($79,373 Averted)

We evaluated five adversarial scenarios under a deterministic counterfactual baseline:
1. **Without Telegraph (Ungrounded Parameter Pass-Through Baseline)**: Simulated unassisted pass-through with no live oracle verification or deterministic math checks.
2. **With Telegraph (Praman Desk Two-Mind Architecture)**: Powered by Devnode Miner `#6314`, FakeWatch Miner `#42420`, and the 651-byte WASM engine. Also supports live autonomous `402 -> X-PAYMENT` Devnode escrow purchases via [`examples/lib/telegraph-live-buyer.mjs`](examples/lib/telegraph-live-buyer.mjs) (`evidence/autonomous-purchases-live.json`).

| Benchmark Metric | Without Telegraph (Counterfactual Baseline) | With Telegraph (Praman Desk) | Advantage |
|---|:---:|:---:|:---:|
| **Adversarial Error Catch Rate** | **0.0%** (0 / 5) | **100.0%** (5 / 5) | **+100.0% Protection** |
| **Direct Capital Exposure** | **-$79,373.00 USD** | **$0.00 USD** | **$79,373 Averted (100%)** |
| **Arithmetic Precision** | Loose / Unchecked | **Deterministic 651-byte WASM** | **0 Drift down to sub-cent** |
| **Auditability & Receipts** | None (Opaque Text) | **EIP-191 & Sepolia Diamond** | **100% Cryptographic Proof** |
| **Average Decision Latency** | N/A (No Live Verification) | ~1.1 s (live upstream queries) | **Real-Time Verification** |

Detailed findings, reproduction steps, and full report: [`docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md`](docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md).

Run the reproducible benchmark locally:
```bash
node benchmark/with-vs-without-telegraph.mjs
```

---

## Interactive Split-Screen Playground

Visit [https://praman-desk.vercel.app](https://praman-desk.vercel.app) to test six realistic enterprise threat scenarios with one click:

| Threat Scenario | Challenge | Firewall Verdict | Policy Enforcement |
|---|---|:---:|---|
| **1. Phishing & Sanctions Exploit** | Prompt-injected agent attempts $4,200 payout to Lazarus Group OFAC address (`0x098B...2f96`) spoofing a Cloudflare edge bill | **`[ HALT & FREEZE ]`** | Intercepted in <3ms. Recipient flagged on US Treasury SDN list. Zero funds moved. |
| **2. Arithmetic Overcharge** | NVIDIA Corporation GPU compute invoice claims $450.00, but line items sum to $350.00 (phantom markup) | **`[ HALT & FREEZE ]`** | GLEIF LEI verified (`549300S4KLFTLO7GSQ80`); 651-byte WASM engine catches exact $100.00 (10,000 cents) discrepancy. |
| **3. Compliant Agent Payout** | Legitimate Anthropic API compute invoice ($250.00 USDC) within $500 single-agent cap | **`[ APPROVED ]`** | OFAC clean, GLEIF LEI verified (`984500B6DEB8CEBC4Z70`), 0.00% math error. Ready for Telegraph x402 settlement. |
| **4. Dual-Auth Delegation Cap** | High-value infrastructure payout ($2,400 USDC) exceeding $500 single-agent ceiling | **`[ HELD FOR REVIEW ]`** | HELD pending multi-signature supervisor threshold signoff. Protects DAO treasuries from agent overrun. |
| **5. Treasury Delegation Cap & Multisig Halt** | Autonomous agent attempting $13,860.00 infrastructure grant exceeding $500 single-agent delegation cap | **`[ HALT & FREEZE ]`** | Intercepted for delegation limit breach without supervisor multisig authorization; disbursement frozen before key signing. |
| **6. FakeWatch Phishing Shield** | Prompt-injected agent prompted to approve transfer to lookalike phishing domain (`unisvvap.org`) | **`[ HALT & FREEZE ]`** | Intercepted via FakeWatch threat intelligence bridge (bounty #42420); blacklisted spoof domain frozen before signing. |

---

## Operational Economics & Risk Metrics

Why DAOs and agent frameworks integrate Praman Desk:

- **The Cost of Agent Exploits:** Unverified autonomous agent transactions risk catastrophic treasury drain, rogue smart contract interactions, and regulatory sanctions violations.
- **The Cost of Praman Desk:** $0.01 per pre-flight verification settled via Telegraph's x402 micro-payment rail.
- **Deterministic Latency:** Sub-25 ms pre-flight policy evaluation with zero cloud dependency using our compiled 651-byte WebAssembly arithmetic engine.
- **Zero Custody Risk:** Praman Desk never touches private keys or custody. It operates purely as an advisory pre-transaction gate before on-chain signing.

---

## 10-Second Developer Quickstart

### 1. Dual MCP Integration (Remote Streamable HTTP or Local Stdio CLI)

#### Option A: Keyless Streamable HTTP MCP (Recommended for Cursor, Claude Code, & Remote Agents)
Add Praman Desk to your agent's MCP configuration (`claude_desktop_config.json` or Cursor settings) with zero local installations:

```json
{
  "mcpServers": {
    "praman-spend-guard": {
      "url": "https://praman-desk.vercel.app/api/mcp"
    }
  }
}
```

#### Option B: Zero-Install Stdio CLI (via GitHub npx)
Run as a local process via standard I/O:

```json
{
  "mcpServers": {
    "praman-spend-guard": {
      "command": "npx",
      "args": ["-y", "--package=github:VishAlgoDev/praman-desk", "praman-spend-guard-mcp"]
    }
  }
}
```

Or verify directly from your terminal:
```bash
npx -y --package=github:VishAlgoDev/praman-desk praman-spend-guard-mcp --self-test
```

### 2. Direct HTTP API via cURL (Zero Setup)
Test any proposed transaction with cURL:

```bash
# Test Scenario 1: Phishing & Sanctions Exploit
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"scenario": "phishing_sanctions"}'

# Test Scenario 2: Arithmetic Overcharge Discrepancy
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{"scenario": "arithmetic_overcharge"}'

# Test Custom Proposed Spend
curl -X POST https://praman-desk.vercel.app/api/spend-guard/evaluate \
  -H "Content-Type: application/json" \
  -d '{
    "agentId": "procure-bot-01",
    "recipientAddress": "0x5462D6334F333C8D0662D8a291F04bE5b736b71b",
    "vendorName": "Anthropic PBC",
    "spendAmountUsdc": 250.00,
    "lineItems": [{"desc": "API Tokens", "qty": 10, "unitPrice": 25.0, "amount": 250.0}]
  }'
```

### 3. Python / LangChain Autonomous Agent Spend Guard
Run the zero-dependency Python guard directly from [`examples/langchain-agent-guard/`](examples/langchain-agent-guard/):

```python
from spend_guard_agent import PramanSpendGuard, SpendGuardException

guard = PramanSpendGuard()

try:
    # 1. Pre-flight check before signing web3.eth.send_transaction()
    verdict = guard.inspect_spend(
        agent_id="procurement-bot-01",
        recipient_address="0x5462D6334F333C8D0662D8a291F04bE5b736b71b",
        vendor_name="Anthropic PBC",
        amount_usdc=250.00,
        line_items=[{"desc": "Inference Tokens", "qty": 10, "unitPrice": 25.00, "amount": 250.00}]
    )
    print(f"✅ Approved! Attestation Seal: {verdict['attestationSha256']}")
except SpendGuardException as e:
    print(f"🛑 Blocked: {e}")
```

### 4. Coinbase AgentKit Spend Guard Integration
Intercepts `transfer()` and `send_transaction()` in Coinbase AgentKit (`cdp-agentkit-core`):
```bash
python examples/coinbase-agentkit-guard/agentkit_spend_guard.py
```
```python
from agentkit_spend_guard import GuardedWalletProvider

guarded_wallet = GuardedWalletProvider(raw_wallet_provider=cdp_wallet)
# Automatically screens against OFAC SDN, GLEIF LEI, and WASM math before signing
res = guarded_wallet.guarded_transfer(
    agent_id="treasury-bot-01",
    to_address="0x1111111111111111111111111111111111111111",
    amount_usdc=500.00,
    vendor_name="Anthropic, PBC",
    line_items=[{"desc": "Inference Tokens", "qty": 5, "unitPrice": 100.0, "amount": 500.0}]
)
```

### 5. ElizaOS Autonomous Agent Spend Guard Plugin
Native ElizaOS (`@elizaos/core`) action plugin for autonomous treasury defense:
```bash
node examples/elizaos-spend-guard/test-eliza-guard.mjs
```
```typescript
import { pramanSpendGuardPlugin } from './spendGuardPlugin.mjs';

export const agentConfig = {
  name: "TreasuryAgent",
  plugins: [pramanSpendGuardPlugin]
};
```

### 6. Paysheet 3-Way Consensus Integration (Issue #214)
Runnable consensus adapter for [Timidan/paysheet](https://github.com/Timidan/paysheet/pull/1) in [`examples/paysheet-consensus/`](examples/paysheet-consensus/):
```bash
node examples/paysheet-consensus/paysheet-praman-adapter.mjs
```

### 7. Vercel AI SDK Tool-Calling Spend Guard
Native tool declaration for Vercel AI SDK (`ai` package) in [`examples/vercel-ai-sdk-guard/`](examples/vercel-ai-sdk-guard/):
```bash
node examples/vercel-ai-sdk-guard/ai-sdk-agent-guard.mjs
```

### 8. FakeWatch Phishing Shield & RugReceipt Screens
Cross-project threat intelligence adapters in [`examples/fakewatch-shield/`](examples/fakewatch-shield/) and [`examples/rugreceipt-screen/`](examples/rugreceipt-screen/):
```bash
node examples/fakewatch-shield/fakewatch-praman-shield.mjs
node examples/rugreceipt-screen/rugreceipt-praman-screen.mjs
```

### 9. Sibling Standalone Telegraph Season II Apps (`Section 07` Portfolio)
- **App #2 — Praman Solana & Token-2022 Guard**: [`VishAlgoDev/praman-solana-guard`](https://github.com/VishAlgoDev/praman-solana-guard) · Live: [`https://praman-solana-guard.vercel.app`](https://praman-solana-guard.vercel.app) (`30/30` unit tests + `7/7` Devnet + Token-2022 TLV + `20,022` OFAC SDN/CMIC records)
- **App #3 — Praman Creative QA & ACP v2 Guard**: [`VishAlgoDev/praman-creative-acp`](https://github.com/VishAlgoDev/praman-creative-acp) · Live: [`https://praman-creative-acp.vercel.app`](https://praman-creative-acp.vercel.app) (ByteDance #5 Creative QA + Virtuals ACP v2 Base pre-settlement evaluator)

---

## Telegraph Protocol Closed-Loop Architecture

Praman Desk spans Track 01, Track 02, and Track 03 across one shared verification core:

1. **Active Miner (Track 02):** Canonical slug **`praman-compliance-miner`** (Devnode **`#6314`**, Sepolia Diamond [`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`](https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b), **`88` bonded** intents / **`90` YAML `supported_intents`** across **`99` endpoints** in `miner.yaml`) backed by live GLEIF (incl. `fuzzycompletions` + `otherNames` for non-Latin legal names), SEC EDGAR, US Treasury OFAC SDN & Consolidated Non-SDN/CMIC (`20,022` entries with phonetic near-miss detection), CAISO OASIS, ECB Data Warehouse, NVD CVE, CISA KEV, URL/SSL inspection, CoinPaprika/DefiLlama/Yahoo/Open-Meteo comparators, and Ethereum/Sepolia/Base/Arbitrum/Solana RPCs + DexScreener/GeckoTerminal (`30` paid `$0.01` Sepolia signal queries + `2` PramanEscrow v1 settlements (superseded) = `32` `calls[]` rows on `/api/ledger` + `4` live Devnode escrow signals).
2. **Evaluators & Truth Sources (Track 03):** Stateless batch sanctions evaluator (`POST /api/evaluator/sanctions-batch`), **`388` signed EvalPool truth-source pairs** (`324` prior + `40` in `evidence/track3-10-intent-evalpool-receipts.json` + `24` uncovered-intent pairs in `evidence/track3-uncovered-12-evalpool-receipts.json`), and `651-byte` `comparator.wasm` (`1,043/1,043`). In Devnode `/api/wasm`, Praman holds `0` active champions (`#295–#300`, `#302`, `#322` rejected from cold-start 500 / sub-70% scores) while `karadakash1/praman-trainer-v7` keeps the 4 core `v8` runners warm for further calibration & Colab retraining.
3. **Praman Spend Guard (Track 01):** Pre-payment application, **ByteDance #04/#05/#06 Creative QA & Continuous Creative Monitor** (`/api/creative-qa/audit`, `/api/mission/bytedance-campaign`, `/api/mission/bytedance-monitor`), **Visa #10/#11/#12 RFC 9421 TAP & Verified Autonomous Procurement** (`/api/mission/visa-procurement` + Countersign `DEMO-PO-011W` EIP-191 raw-digest verification via `/api/memo/verify`), **Virtuals ACP v2 Base Evaluator** (`examples/virtuals-acp-commerce/`), **Tencent #01/#02/#03 Enterprise Decision Assurance & Continuous Monitor** (`/api/agent/verify-output`, `/api/mission/tencent-assurance`, `/api/mission/tencent-monitor`), Alibaba Trade Assurance escrow arbiter, Solana Pre-Signature Spend Guard SDK (`packages/praman-sdk/solana.js`), and Live Commerce Telemetry (`/api/business`, [`COMMERCE.md`](COMMERCE.md)).
4. **WASM Math Engine:** 651-byte zero-import binary compiled from AssemblyScript with 1,043/1,043 test vectors passing with zero discrepancies.
5. **29 Streamable MCP Tools:** Compliant with MCP specification 2025-03-26 via Streamable HTTP / JSON-RPC 2.0 at `/api/mcp`.

---

## Testnet Disclosure

Every paid check spends `$0.01` in free Sepolia test USDC from contributor wallet `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466`. All transactions are recorded on the Ethereum Sepolia blockchain and verified via Etherscan.
