# Track 3 Empirical Evaluator Discrimination Benchmark

> Run date: 2026-12-02T13:35:53.637Z
> Reproduce: `node benchmark/track3-evaluator-discrimination.mjs`
> Raw output: `benchmark/track3-discrimination-results.json`

## Summary Metrics

- **Preference Pairs Tested:** 10 (20 total positive/negative evaluations)
- **Pairwise Separation:** 10/10 (100.0%)
- **Classification Accuracy:** 100% (TP=10, TN=10, FP=0, FN=0)
- **Precision / Recall / F1:** 1 / 1 / 1

## Pair-by-Pair Discrimination Results

| Case ID | Domain / Bounty | Reference | Valid Accepted | Broken Rejected | Clean Separation |
|---|---|---|---|---|---|
| WASM-01-EXACT | INVOICE_LEDGER_RECONCILE_GENERAL | PO-7781 exact tie-out ($12,400.00) | YES | YES | PASS |
| WASM-02-OVERBILL-20K | INVOICE_LEDGER_RECONCILE_GENERAL | PO-ALI-9021 ($80k delivered vs $100k billed) | YES | YES | PASS |
| BOUNTY-250-URL-SAFE | URL_SAFE_GENERAL (bounties #250) | WhatsApp lookalike phishing vs legitimate base.org | YES | YES | PASS |
| BOUNTY-226-URL-SCAN | URL_SCAN_VERDICT (bounties #226) | Phishing host coinbase.com.phishing-verify.io vs huggingface.co | YES | YES | PASS |
| BOUNTY-248-SLA | SLA_COMPLIANCE_GENERAL (bounties #248) | 20 min downtime (compliant 99.95%) vs 47 min downtime (breach 99.89%) on 99.9% 30d SLA | YES | YES | PASS |
| BOUNTY-211-STORM | STORM_ALERT_GENERAL (bounties #211) | Location-exact geocoding (Denver CO -> US, never India cyclone) | YES | YES | PASS |
| SANCTIONS-ABBREV-COLLISION | SANCTIONS_SCREENING_MATCH_GENERAL | Banco Nacional de Cuba (SDN true hit) vs MSF Medical Ltd abbreviation collision (false positive) | YES | YES | PASS |
| VENDOR-AML-RED-FLAG | VENDOR_VERIFY_GENERAL | SteelCore Industries minor BO + nominee trust + 2-mo EIN (flagged) vs clean LEI entity SAP SE | YES | YES | PASS |
| GOLD-RUSH-UNFAMILIAR | MINING_INTELLIGENCE_GENERAL | Mount Morgan 494270 verified vs unknown 999999 fail-closed | YES | YES | PASS |
| SMART-CONTRACT-TXORIGIN | SMART_CONTRACT_AUDIT_GENERAL (bounties #224) | Safe view function vs tx.origin auth vulnerability | YES | YES | PASS |
