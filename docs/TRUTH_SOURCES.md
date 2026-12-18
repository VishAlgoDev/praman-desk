# Truth sources for deterministic intents

Evaluation material for Telegraph Season II Part 2, submitted under the
Business & Commerce mission (#266). These are **truth sources**, not miners:
they register nothing on-chain, are never routed traffic and are never paid as
a miner. They give the network a reference value for deterministic intents that
currently have none.

Format follows the published contributor flow
(anjoman.ai/docs/scoring/contribute-evaluation-data): a keyless public API
described in the miner YAML schema, uploaded as one row with
`label_kind: truth_source`. JSON is an accepted alternative to YAML, so the
documents here are JSON and need no YAML parser.

## What ships

| Intent | Source | Answer field | Verified |
|---|---|---|---|
| `FX_NOW_CAD` | Frankfurter (ECB reference rates) | `rates.CAD` | live |
| `FX_NOW_EUR` | Frankfurter (ECB reference rates) | `rates.EUR` | live |
| `FX_NOW_SEK` | Frankfurter (ECB reference rates) | `rates.SEK` | live |
| `CURRENCY_EXCHANGE_CONVERT` | Frankfurter, amount form | `rates.<target>` | live |
| `CRYPTO_PRICE_USD` | Kraken public ticker | `result.<pair>.c[0]` | live |
| `WEATHER_CHECK_TEMPERATURE` | Open-Meteo current weather | `current.temperature_2m` | live |

All six are free, keyless and public. Each is a single GET with at most one
numeric answer, so the reference value is unambiguous.

## Reproduce

```bash
npm run verify:truth        # structure: 78 checks
npm run verify:truth:live   # structure + one real call per source: 84 checks
```

The live run prints the value each source returned, for example:

```
PASS  fx-now-eur.json: live FX_NOW_EUR -> 0.8531 via rates.EUR
PASS  crypto-price-usd.json: live CRYPTO_PRICE_USD -> 1440.37 via result.<pair>.c[0]
PASS  weather-temperature.json: live WEATHER_CHECK_TEMPERATURE -> 10.1 via current.temperature_2m
```

The validator enforces the published admission rules: keyless `auth.type`,
absolute public https host, no embedded credentials, no private or loopback
hosts, path-only `external_path`, GET only, at most 32 endpoints, under 32 KB,
and every declared intent listed by an endpoint. Negative-tested: a source with
`auth.type: apikey`, an `http://localhost` base URL and an unlisted intent fails
all three checks and exits 1.

## Two intents that are not covered here

Both were investigated and are reported as open questions rather than filled
with a source that does not answer the intent.

### `SSL_VERIFICATION_CERT` — no keyless API returns a boolean

The intent answers `certificate_valid`. Every keyless candidate returns
something else:

| Candidate | Result |
|---|---|
| `api.ssllabs.com/api/v3/analyze` | returns `status` and endpoint grades, not a validity boolean; rate-limited, asynchronous |
| `crt.sh?output=json` | certificate-transparency records with `not_after`; validity has to be computed, which a truth source cannot do |
| `api.certspotter.com` | issuance records, same problem |
| `ssl-checker.io/api/v1/check/<host>` | serves an HTML page, not JSON |

A source that returns a non-boolean would produce a reference the intent's
answer format cannot compare, so none was uploaded.

### `STOCK_PRICE_US_EQUITY` — the working endpoint needs a path parameter

`query1.finance.yahoo.com/v8/finance/chart/AAPL` answers correctly
(`chart.result[0].meta.regularMarketPrice`, verified live), but the ticker sits
in the path. The query-param alternative (`/v7/finance/quote?symbols=`) returns
401. Whether the request builder substitutes a parameter into the path is not
settled by the published documentation, and the contribution guidance says to
ask rather than guess.

## Open question for maintainers

For sources whose value varies per question, do endpoint parameters map to the
intent's ask names? Concretely:

- `CURRENCY_EXCHANGE_CONVERT` asks `from_currency`, `to_currency`, `amount`;
  Frankfurter expects `from`, `to`, `amount`. The source here declares the API's
  own names.
- `CRYPTO_PRICE_USD` asks `symbol`; Kraken expects a pair code such as `ETHUSD`.
  The source declares `pair`.
- `WEATHER_CHECK_TEMPERATURE` asks `location`; Open-Meteo expects
  `latitude`/`longitude`. The source declares the coordinates and relies on the
  material check completing a named place, which the documentation describes.

If mapping is by ask name, these three rows will be rejected with a reason code
and can be re-uploaded with renamed parameters. The FX sources are unaffected:
their target currency is pinned in `external_path` and needs no mapping.

## Upload

Each intent is uploaded separately. Rows are in `eval/truth-sources/upload/`:

```bash
# one file per intent, one JSON object per line
ls eval/truth-sources/upload/
# CRYPTO_PRICE_USD.jsonl  CURRENCY_EXCHANGE_CONVERT.jsonl  FX_NOW_CAD.jsonl
# FX_NOW_EUR.jsonl  FX_NOW_SEK.jsonl  WEATHER_CHECK_TEMPERATURE.jsonl
```

Upload through the Anjoman Evaluate page for each intent, signed with the
submitting Ethereum key. Rows are checked on arrival and appear as `eligible`
or `rejected` with a reason; a row uploaded during epoch N is first used from
epoch N+1.

Two things to keep in mind before promising coverage:

- an intent is scored against truth sources only once they come from at least
  three different contributors (`min_submitters`), so a single upload does not
  make an intent rankable;
- the pool is public data, so re-uploading the same API call for the same intent
  is a `duplicate_case`, and a different name or slug does not make it distinct.
