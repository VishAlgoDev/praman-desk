# Telegraph Cascade — integration

Five reusable miners and seven product routes over one engine,
`src/intelligence/cascade-engine.mjs`. Every response states what it knows and what it
does not: each item carries an `epistemic_class` of `CONFIRMED_FACT`, `ESTIMATE`,
`PROJECTION`, `SIMULATED_DETONATE` or `UNKNOWN`.

Base URL: `https://praman-desk-live.vercel.app`

## The rule this build follows

A field is filled when a source answered, and reported as `UNKNOWN` with a reason when it
did not. Nothing is inferred to look complete. Concretely:

- A headline is `CONFIRMED_FACT` for the publication event — this publisher published this
  title — and each source carries `does_not_establish` saying the claim itself is not
  adjudicated here.
- Shared infrastructure is `CONFIRMED_FACT` as an observation, while
  `shared_infra_is_causal` is always `false`. Sharing is observable; causation is not.
- A consequence is `PROJECTION` (or `SIMULATED_DETONATE`), never `CONFIRMED_FACT`.
- A share price is a live quote. It is never presented as a loss, and
  `does_not_establish` says so.
- An unresolved prediction is excluded from Brier, not scored as if it failed.

## Miners

| Route | Intent | Live source |
| --- | --- | --- |
| `GET /api/miner/cyber-incident-brief` | `CYBER_INCIDENT_BRIEF` | Google News RSS, dated |
| `GET /api/miner/infra-dependency-graph` | `INFRA_DEPENDENCY_GRAPH` | DNS, MX, NS, TXT, TLS |
| `GET /api/miner/cascade-impact-model` | `CASCADE_IMPACT_MODEL` | reasoning + optional live quote |
| `GET /api/miner/australian-soci-context` | `AUSTRALIAN_SOCI_CONTEXT` | SOCI Act 2018 text |
| `GET /api/miner/forecast-calibration` | `FORECAST_CALIBRATION` | in-process ledger |

All accept `GET` with query parameters and `POST` with a JSON body.

### Incident brief

```
GET /api/miner/cyber-incident-brief?entity=NAB&as_of=2026-12-01T00:00:00Z
```

```json
{
  "ok": true,
  "intent": "CYBER_INCIDENT_BRIEF",
  "entity": "NAB",
  "as_of": "2026-12-01T00:00:00.000Z",
  "replay_safe": true,
  "what_happened": { "label": "what_happened", "value": "…", "epistemic_class": "CONFIRMED_FACT",
                     "caveat": "verbatim headlines; the underlying claims are unverified here" },
  "affected_services": { "label": "affected_services", "value": null, "epistemic_class": "UNKNOWN",
                         "reason": "no public source in the retrieved set names affected services" },
  "recovery_status": { "value": null, "epistemic_class": "UNKNOWN" },
  "sources": [ { "title": "…", "url": "https://…", "publisher": "…", "published": "2026-11-30T…",
                 "epistemic_class": "CONFIRMED_FACT",
                 "does_not_establish": "the truth of the claim in the headline" } ],
  "sources_dropped_by_as_of": 0,
  "verdict": "REPORTED",
  "confidence": 0.9
}
```

### Infrastructure graph

```
GET /api/miner/infra-dependency-graph?domain=nab.com.au
```

Returns `nodes` (nameservers, MX, addresses, SPF, DMARC, TLS, provider hints), `edges`,
and `shared_infra_is_causal: false`. Provider hints are `ESTIMATE` because a DNS pattern
is a hint, not an inventory.

### Impact model

```
GET /api/miner/cascade-impact-model?target=aws-ap-southeast-2&horizon=7d&scenario=worst
```

`target` is one of `aws-ap-southeast-2`, `port-of-melbourne`, or supply `entity` for a
real incident. `horizon` is `24h|7d|30d`, `scenario` is `best|baseline|worst`.
`confirmed_facts` are identical across scenarios and marked `locked`; only projection
nodes move.

### SOCI context

```
GET /api/miner/australian-soci-context?entity=NAB
```

```json
{ "mappings": [ { "entity": "NAB", "section": "12G", "asset_class": "critical banking asset",
                  "citation": "Security of Critical Infrastructure Act 2018 (Cth) s 12G",
                  "citation_url": "https://www.legislation.gov.au/C2018A00029/latest/text",
                  "verified_public_source": true,
                  "requires_further_investigation": "whether this entity is a designated critical infrastructure asset; the Register is not public (s 22)" } ] }
```

Section titles were read from the current compilation of the Act. Whether a named
organisation is a *designated* asset cannot be confirmed publicly: s 22 provides that the
Register is not made public. This is not legal advice.

### Calibration

```
GET  /api/miner/forecast-calibration
POST /api/miner/forecast-calibration   {"action":"record","claim":"…","p":0.6}
POST /api/miner/forecast-calibration   {"action":"resolve","id":"p1","outcome":1}
```

Brier is `mean((p - o)^2)` over resolved rows only. `excluded_unresolved` reports the rows
left out. A row cannot be resolved twice.

## Product API

| Route | Purpose |
| --- | --- |
| `GET /api/cascade/incidents` | briefs for the six reference entities, or `entity=<any org>` |
| `GET /api/cascade/detonate` | simulated detonation, `SIMULATED_DETONATE` |
| `GET /api/cascade/replay` | strict `as_of` cut-off; `as_of` is required |
| `GET /api/cascade/footprint` | profile to direct/indirect exposure |
| `POST /api/cascade/diff` | two snapshots to changed/unchanged/follow-ups |
| `GET|POST /api/cascade/predictions` | the same ledger as the miner |
| `GET|POST /api/cascade/webhooks` | register a signed webhook |

Reference entities: Woolworths Group, Yotpo, Department of Home Affairs, Australia Post,
NAB, Bunnings. Any other organisation works through `entity=`; nothing is hardcoded per
customer.

### Replay invariant

`GET /api/cascade/replay?as_of=2026-06-01T00:00:00Z` returns no item dated after the
cut-off. Undated items are excluded rather than assumed to be older than the cut-off, and
`future_items_excluded` reports how many were dropped. Replay without `as_of` is refused
rather than silently returning live data.

### Detonation

```json
{ "intent": "CASCADE_DETONATE", "is_simulation": true,
  "epistemic_class": "SIMULATED_DETONATE",
  "warning": "SIMULATED_DETONATE: no such event is asserted to have occurred. Every consequence below is modelled." }
```

### Webhooks

Registration requires an `https` URL that is not private, loopback, link-local or
`.internal`, and a secret of at least 16 characters. Payloads are signed with
`x-praman-signature: sha256=<hmac>` over the exact JSON body, HMAC-SHA256. The SSRF guard
rejects `127.0.0.1`, `10.x`, `192.168.x`, `172.16-31.x`, `169.254.x`, `localhost` and
`http://`.

## v2 additions (Dec 2026)

**Advisory signal.** Every brief now carries an `advisories` block sourced from the CISA
Known Exploited Vulnerabilities catalogue (about 1,860 entries, republished daily) plus an
NVD lookup for any `CVE-YYYY-NNNN` in the question. `verdict` is one of `ADVISORY_MATCH`,
`NO_ADVISORY_MATCH` or `CATALOG_UNAVAILABLE`; the last is used when the catalogue cannot be
fetched, so an unreachable source never reads as "clean". Matching is on vendor and product
tokens with generic corporate words removed, and every match states that it does not
establish that the organisation uses the affected product.

**ASX quotes.** `follow_the_money` resolves ASX codes (`WOW.AX`, `NAB.AX`, `WES.AX`) through
the public Yahoo chart feed and reports exchange, currency, previous close and market time.
Bunnings is labelled as a Wesfarmers subsidiary rather than a separately listed company. An
unlisted entity (Yotpo, Home Affairs, Australia Post) returns `UNKNOWN` with the reason
instead of a number.

**Shared infrastructure matrix.** `GET /api/cascade/shared-infra` resolves NS, MX, TXT and
TLS for the six reference domains and reports where two organisations are observed to share
a provider, a nameserver or a mail host. Each observation is an arc with
`epistemic_class: CONFIRMED_FACT`; `shared_infra_is_causal` is always `false`.

**Caching.** Live reads (news RSS, KEV, quotes, DNS) go through a stale-while-revalidate
cache: fresh for 180 s, served stale for up to 300 s while one background refresh runs. A
demo reload therefore costs no upstream request. Tests pass `cache: null` to bypass it.

**Desk.** `cascade.html` numbers map markers and explains them in a legend, draws one arc per
observed sharing edge, renders the advisory table, and includes a Statseeker-compatible
assurance panel whose figures are labelled `SIMULATED` in the response and in the UI.

## Known limits

- **Persistence is ephemeral by default.** The ledger and webhook registry live in the
  serverless process. Without `CASCADE_KV_URL`, `DATABASE_URL`, `POSTGRES_URL` or
  `KV_REST_API_URL`, `persistence` is `ephemeral-in-memory` and entries are lost on a cold
  start. The response says so; it does not claim durability.
- **The Register of Critical Infrastructure Assets is not public** (SOCI Act s 22), so
  designation cannot be confirmed by any endpoint here.
- **Headlines are attributed, not adjudicated.** A breach claim in a headline is not
  confirmed by this service.
- **The desk map is schematic.** It plots a marker only where a returned item states a
  location, which today means the modelled detonation target. It does not invent site
  locations.
- **`cascade.html` is served by the static host.** `scripts/serve-local-api.mjs` is an API
  harness and 404s every static file, including pages that already ship.

## Integrating as an agent

The same ten operations are exposed over MCP (`mcp/server.mjs`): `cascade_incident_brief`,
`cascade_infra_graph`, `cascade_impact_model`, `cascade_soci_context`,
`cascade_predictions`, `cascade_incidents`, `cascade_detonate`, `cascade_replay`,
`cascade_footprint`, `cascade_diff`. An agent receives the same structure a human sees in
the desk, including the epistemic class on every item.

## Verification

`node scripts/test-cascade-engine.mjs` — 108 invariants: epistemic separation, replay
zero-leakage (including undated items failing closed), `shared_infra_is_causal === false`,
detonation tagging, confirmed-fact locking across scenarios, Brier arithmetic with
UNRESOLVED exclusion, append-only refusal, footprint matching, diff follow-ups, HMAC
signing against an independent computation, SSRF rejection, persistence honesty, and
6 + 2 entity coverage. Wired into `npm test`.
