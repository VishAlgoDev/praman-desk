# Intelligence bought through Telegraph: receipts

Praman Desk buys specialist answers from other teams' Devnode miners through Telegraph's ranked routing and pays per answer from a testnet escrow. Every purchase below returns a `signal_hash` and a payment `receipt_hash` from the Devnode node. All purchases are operator-run test purchases on Ethereum Sepolia (test USDC). They are not external customer demand.

## Specialist purchases on 2026-12-03 (evidence/escrow-specialist-5apps.json)

Each purchase was made by one of our five single-purpose apps. Telegraph picked the top-ranked miner for the intent (`served_rank: 1`).

| Our app | Intent | Question | Miner that answered | What it returned | Cost | Signal hash | Receipt hash |
|---|---|---|---|---|---|---|---|
| praman-solana-guard | SANCTIONS_SCREENING_MATCH_GENERAL | Screen Lazarus Group against US Treasury OFAC SDN. | #6121 TxLens (another team) | matched: true, LAZARUS GROUP on the OFAC SDN list, match score 1 | $0.01 | `0x3be8311a453a1e59dfbf88ab67df5bff6c74da5e0858d25e506d3b60ce5cf0f3` | `0xc1cb8bb64c7e67a7f738862e52089ae0f98a90d78c3ebff16753f2f604256aca` |
| praman-p2p-assurance | VALIDATOR_PERFORMANCE_VERIFY_GENERAL | Verify live Ethereum validator performance for validator index 2297199. | #6255 PREFLIGHT (another team) | effective balance 32,000,000,000 gwei (32 ETH) | $0.01 | `0xbf094e7640f86725973349049f039e14ada9f1e03cf19bfb7156f11ba71a4f91` | `0x295041aa1eca5ababc9cbe99e849166edbfbabff0c16883472e2879e96e2795c` |
| praman-statseeker-sla | DNS_RECORD_LOOKUP_GENERAL | Verify live MX DNS records for cloudflare.com. | #6204 ChainSight (another team) | has_record: true | $0.01 | `0x96e77dfc8c76b36a3f3c6c85dba9be02acbd7c442089a7ecaa7b312b581deb72` | `0x12fef58a462b8cdf60718914a440bf7293a87bde8f0de271472de5ef7fe68ab5` |
| praman-gold-rush-explorer | MINING_INTELLIGENCE_GENERAL | Mount Morgan Mine Queensland GSQ Site 494270 historical production. | #6204 ChainSight (another team) | production findings incl. "2.5 million troy ounces of gold", "1904 - 1990" | $0.03 | `0x1efa2ec75817252ccfe05f4489c540c9df38885a31f0974145ee553b39278acf` | `0x9c773db9291326d85be14bb4fcff486954fa45069fcdeef948c793340952aec4` |
| praman-creative-acp | CONTRACT_OBLIGATION_AUDIT_GENERAL | Audit commercial deliverable agreement under ACP escrow. | #6314 Praman (our own miner, self-routed) | verdict Unclear: deliverable and escrow terms listed, no clause text supplied | $0.01 | `0xfdf3570f057173e65d1c6e48fa258fceefd5eeb2081553af7ae7e1c4b9b9555c` | `0xac06705bc0704761d54ac87c55466b398c58946a301a258096ff1b633c383b5b` |

Four of the five purchases were answered by other teams' miners. The fifth was routed to our own miner; it is listed for completeness and is not counted as external supply.

## How a purchased answer is used

- **Sanctions second opinion.** Praman screens counterparties against OFAC SDN, OFAC Consolidated, EU and UN lists it holds itself. A purchased TxLens answer is an independent check from a different implementation. For Lazarus Group both agree (match).
- **Validator and DNS facts for the P2P.org and Statseeker apps.** The purchased values come from other teams' infrastructure, so they can be compared with Praman's own beacon-node and DNS reads (`/api/miner/validator-performance`, `/api/miner/dns-lookup`).

## Paid ledger (Sepolia)

`GET https://praman-desk-live.vercel.app/api/ledger` lists 32 paid Telegraph calls ($0.30 total test USDC) from wallet `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466`, each with its intent, the miner that answered and a Sepolia Etherscan link. The page `/ledger` shows the same entries.

## Reproduce

```bash
# One purchase via the Telegraph MCP / ask endpoint (requires a funded Telegraph escrow)
curl -s https://praman-desk-live.vercel.app/api/ledger | head -c 600
cat evidence/escrow-specialist-5apps.json | head -80
```
