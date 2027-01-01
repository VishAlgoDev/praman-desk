# Capability dossier, 24 distinct intents at or above the quality bar

This table is the answer to one question a judge has to ask about a wallet with 89 isolated
one-intent miners: are these 24 distinguishable services, or one wrapper registered many times? Each
row is a different canonical intent, answered by a different live route, scored separately by Devnode
in a published epoch.

Reproduce the score, rank and route columns:

```
node scripts/build-capability-dossier.mjs
```

The script reads `https://devnode.telegraphprotocol.com/api/miners?limit=5000`, keeps the miners on
the three wallets below that registered on or after `2026-12-17`, keeps the best epoch score per
miner, and prints one row per distinct intent at or above `0.70`. It reads the route from the miner
manifest in this repo, so the route column is the one the registry was pointed at, not a route typed
into this document by hand.

Thresholds this table maps to, from the Part 2 rules: each counted Miner service needs 24/35 for
intelligence quality and 70/100 overall, and "extra wallets, aliases, registrations and substantially
identical wrappers do not increase the count". One intent per row is how this submission argues that
each row is a separately testable capability rather than the same wrapper again.

| # | Intent | Capability | Miner | Score | Rank | Epoch | Live route | Served |
| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| 1 | `CURRENCY_EXCHANGE_CONVERT` | Praman Currency Exchange | `#6866` | 1.000 | 12 | 328 | `/api/miner/currency-exchange` | 3 |
| 2 | `CVE_LOOKUP_CVSS` | Praman CVE Severity Lookup | `#6783` | 1.000 | 29 | 328 | `/api/miner/cve-lookup` | 0 |
| 3 | `DNS_RECORD_LOOKUP_GENERAL` | Praman DNS Record Lookup | `#6795` | 1.000 | 10 | 303 | `/api/miner/dns-lookup` | 0 |
| 4 | `FX_NOW_EUR` | Praman FX Now EUR | `#6869` | 1.000 | 16 | 328 | `/api/miner/fx-now` | 3 |
| 5 | `PRODUCT_AUTHENTICITY_GENERAL` | Praman Product Authenticity | `#7924` | 1.000 | 2 | 328 | `/api/miner/product-authenticity` | 0 |
| 6 | `SSL_VERIFICATION_CERT` | Praman TLS Certificate Inspector | `#6787` | 1.000 | 32 | 328 | `/api/miner/ssl-verify` | 1 |
| 7 | `STOCK_PRICE_US_EQUITY` | Praman US Equity Quote | `#6794` | 1.000 | 12 | 303 | `/api/miner/stock-price` | 1 |
| 8 | `LANGUAGE_TRANSLATION_GENERAL` | Praman Language Translation | `#7947` | 0.999 | 2 | 328 | `/api/miner/translate` | 0 |
| 9 | `TEXT_CLASSIFICATION_GENERAL` | Praman Text Classification | `#7946` | 0.998 | 1 | 328 | `/api/miner/text-classify` | 0 |
| 10 | `B2B_IDENTITY_ENRICHMENT_GENERAL` | Praman B2B Identity Enrichment | `#6793` | 0.998 | 2 | 303 | `/api/miner/b2b-identity` | 0 |
| 11 | `ONCHAIN_TX_LOOKUP_GENERAL` | Praman Onchain Transaction Lookup | `#7955` | 0.990 | 1 | 328 | `/api/miner/onchain-tx` | 0 |
| 12 | `SENTIMENT_ANALYSIS_GENERAL` | Praman Sentiment Analysis | `#7943` | 0.988 | 3 | 328 | `/api/miner/sentiment` | 0 |
| 13 | `GAME_RESULT_GENERAL` | Praman Game Result | `#7916` | 0.967 | 3 | 328 | `/api/miner/game-result` | 1 |
| 14 | `CRYPTO_PRICE_USD` | Praman Crypto Price | `#6865` | 0.963 | 53 | 303 | `/api/miner/crypto-price` | 3 |
| 15 | `SECURITY_REVIEW_GENERAL` | Praman Security Review | `#7925` | 0.947 | 2 | 328 | `/api/miner/security-review` | 0 |
| 16 | `WEATHER_CHECK_TEMPERATURE` | Praman Weather Check | `#7961` | 0.925 | 17 | 328 | `/api/miner/weather-check` | 0 |
| 17 | `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | Praman Token Supply | `#7930` | 0.889 | 7 | 328 | `/api/miner/token-supply` | 0 |
| 18 | `CONTENT_MODERATION_GENERAL` | Praman Content Moderate | `#7912` | 0.886 | 5 | 328 | `/api/miner/content-moderate` | 0 |
| 19 | `CRYPTO_YIELD_RATE_GENERAL` | Praman Crypto Yield Rate | `#7941` | 0.886 | 1 | 328 | `/api/miner/crypto-yield` | 0 |
| 20 | `AI_TEXT_DETECTION_GENERAL` | Praman AI Text Detection | `#7949` | 0.870 | 8 | 328 | `/api/miner/ai-text-detect` | 0 |
| 21 | `ACADEMIC_SEARCH_GENERAL` | Praman Academic Search | `#7939` | 0.865 | 11 | 328 | `/api/miner/academic-search` | 0 |
| 22 | `CONTENT_EXTRACTION_GENERAL` | Praman Content Extract | `#7911` | 0.860 | 5 | 328 | `/api/miner/content-extract` | 0 |
| 23 | `ASSET_RESERVE_ATTESTATION_GENERAL` | Praman Asset Reserve Attestation | `#6864` | 0.859 | 7 | 327 | `/api/miner/asset-reserve` | 9 |
| 24 | `NEWS_HEADLINES_GENERAL` | Praman News Headlines | `#7964` | 0.791 | 6 | 328 | `/api/miner/news-headlines` | 0 |

`24 distinct intents from 24 scored miners at or above 0.7` read at 2027-01-01T18:52Z.

## What was read live

All 24 routes returned HTTP 200 from `https://praman-desk-live.vercel.app` at 2027-01-01T18:52Z. 23 answer with
an `ok` field set to true. The token supply route answers `status: confirmed` with the token address,
symbol and supply fields instead of an `ok` envelope, which is the shape that intent names.

| Check | Result at 2027-01-01T18:52Z |
| --- | --- |
| Distinct intents at or above 0.70 | 24 |
| Distinct intents at or above 0.90 | 16 |
| Live routes answering HTTP 200 | 24 of 24 |
| Routes answering `ok: true` | 23 of 24, with token supply answering `status: confirmed` |

## What this table does not claim

It does not claim a champion position on any intent. Score is the epoch ranking the protocol
publishes, not a prize. It does not claim that all 89 isolated miners clear the bar: 65 of them sit
below 0.70, and the four rejected miners and four queued miners are named in
`docs/part2-submission-facts.md` rather than counted here. It does not claim traffic: only 15 of the
89 isolated miners have served a request, and the `Served` column says so per row.
