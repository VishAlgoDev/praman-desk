# Praman Statseeker Service Assurance

Telegraph Season II, Statseeker use cases #44 (Network Service Assurance & Contract Intelligence), #42 (Predictive Network Reliability), #39 and #40 (retail and pharmacy recovery prioritisation).

## The customer problem

A retailer or pharmacy chain runs thousands of WAN circuits from several carriers. Each carrier contract promises availability, latency and packet-loss targets and pays service credits when it misses them. In practice:

- Credits go unclaimed because nobody reconciles monitoring data against each contract every month.
- Claims that are filed are often wrong. The outage fell inside notified maintenance, the customer caused it, the claim missed the filing deadline, or the credit was over-claimed against the schedule. Carriers reject these and the relationship suffers.
- Static NMS thresholds alert late or on noise, so failing circuits are not replaced before they drop.
- When several sites fail at once, field teams fix them in ticket order instead of by business impact.

## What the product does

One call reads Statseeker telemetry, carrier contracts, incident records, maintenance notices and filed claims, and returns:

1. **Measured SLA per circuit and month** (#44). Downtime comes from `ping_state` transitions on `cdt_device`. Minutes inside excludable windows are removed from the measurement: maintenance notified with enough lead time (§5.1-style clauses), customer-caused incidents, and force majeure backed by a carrier notice. Latency is the p95 of hourly `ping_rtt` and loss is derived from `ping_lost1`/`ping_lost2` (15-second ping rate). Both are calculated over clean hours only.
2. **Credit calculation** against each contract's tier schedule (for example 5%/10%/25% of the monthly fee) with the contract cap applied.
3. **Claim adjudication**. Each claim is VALID, PARTIALLY_VALID or INVALID, with a reason code, the precise reason, and evidence rows (start, end, minutes, classification, source record ids such as `statseeker:cdt_device/1011 ping_state`, `incident:INC-1008`, `maintenance:M-3`).
4. **Recoverable credit**. Breaches with no claim are listed with the amount, deadline and a ready-to-send instruction such as: *File claim for $640.00 with Bluepeak Communications citing MSA-BPC-2026 §2.1 and §7.2 before 2026-12-28T20:45:00Z.* Credits whose deadline has passed are marked FORFEITED.
5. **Early warning** (#42). A causal trend detector runs on `InErrors` (`cdt_port`), loss and RTT. It compares each hour with the same hour of day over the previous 7 days, using a robust MAD z-score that must stay high for 3 hours. It is scored against incident records it never reads, alongside a static-threshold baseline (errors > 500/h, loss > 2%, RTT > 100 ms).
6. **Recovery priority** (#39/#40). Concurrent incidents are ranked by revenue at risk per hour across payments/POS, pharmacy prescription processing, inventory and fulfilment. The ranking accounts for LTE failover coverage and local trading hours, and gives a 1.5x weight to halted prescription processing.
7. **External intelligence with receipts**. For force-majeure claims and the top-ranked incidents, the engine calls live Telegraph miner endpoints (`/api/miner/weather-check`, `/api/miner/storm-alert`) with a 4 s timeout. Each call is logged as a receipt (url, status, latency, excerpt). If the endpoints are unreachable, the assessment still completes and the receipts record the failure.

## How to call it

```bash
# Full assessment: SLA + claims + prediction + prioritisation
curl -s -X POST https://praman-desk-live.vercel.app/api/mission/statseeker-assurance \
  -H "Content-Type: application/json" -d '{"mode":"full"}'

# SLA and claims only
curl -s "https://praman-desk-live.vercel.app/api/mission/statseeker-assurance?mode=sla"

# Adjudicate your own claim against the monitored estate
curl -s -X POST https://praman-desk-live.vercel.app/api/mission/statseeker-assurance \
  -H "Content-Type: application/json" -d '{
    "mode":"sla","external":false,
    "claims":[{"claimId":"X-1","circuitId":"CIR-BPC-REN-03","period":"2026-11","breach":"availability",
      "claimedOutage":{"start":"2026-11-28T20:00:00Z","end":"2026-11-28T20:45:00Z"},
      "claimedCreditUsd":640,"filedAt":"2026-12-02T09:00:00Z"}]}'
```

Modes: `sla`, `predict`, `prioritise`, `full` (default). Optional body fields: `contract`/`contracts`, `telemetry` (Statseeker v2.1 envelope), `claims`, `incidents`, `maintenance`, `circuits`, `sites`, `activeIncidents`, `asOf`, `external` (default `true`). Malformed input returns `ok:false`, `status:400`, and the failing `field`.

Library use: `import { runStatseekerAssurance } from './src/intelligence/statseeker-assurance.mjs'`. The module also exports `assessServiceAssurance`, `predictReliability` and `prioritiseRecovery`. It has no dependencies, and `full` mode runs in about 0.5-1.5 s without external calls.

## Measured results (from `node scripts/test-statseeker-assurance.mjs`, 52/52 checks pass)

Estate: 12 sites (6 stores, 3 pharmacies, 3 distribution centres) and 12 circuits from 3 fictional carriers, with 30 days (November 2026) of hourly telemetry.

| Claim | Circuit | Claimed | Verdict | Approved | Reason |
|---|---|---|---|---|---|
| C-1 | Memphis DC (BPC) | $640.00 | VALID | $640.00 | 113 counted minutes from a fibre cut; 99.7384% vs 99.95%, 10% tier |
| C-2 | Atlanta store (MCS) | $195.00 | INVALID | $0 | All 210 minutes inside maintenance M-3, notified 112 h ahead (72 h required) |
| C-3 | Denver store (NWF) | $110.00 | INVALID | $0 | Filed 17.9 h after the 30-day deadline; the real $110 credit is forfeited |
| C-4 | Columbus DC (BPC) | $1,600.00 | PARTIALLY_VALID | $640.00 | 130 of 270 minutes customer-caused (INC-1008, CHG-77120); 10% tier, not 25% |
| C-5 | Miami pharmacy (MCS) | $97.50 | INVALID | $0 | Force majeure INC-1004 with carrier notice MCS-FM-2026-1114 |
| C-6 | Phoenix store (NWF) | $110.00 | VALID | $110.00 | p95 latency 82.4 ms vs 60 ms |
| C-7 | Chicago store (NWF) | $110.00 | INVALID | $0 | 20-minute outage; 99.9537% meets 99.9% |

The filed claims total $2,862.50, of which $1,390.00 is supportable. Six breaches had no claim; together they are worth **$1,375.00** and are still recoverable (Dallas, Boston and Seattle availability, Reno availability and latency, New York packet loss). Late filing forfeited **$110.00**.

| Early warning (9 unplanned, non-customer outages) | Detected | Missed | False alarms | Precision | Median warning |
|---|---|---|---|---|---|
| Trend detector | 4 | 5 | 2 | 0.714 | 54 h |
| Static thresholds | 3 | 6 | 13 | 0.235 | 43 h |

The trend detector caught the Reno latency drift 52 h ahead; the static thresholds missed it. Neither method caught five outages. Four had no precursor in the telemetry (a fibre cut, a power loss and two sudden equipment failures). The fifth, in Denver, happened 13 hours into the data, before any baseline existed. The trend detector's 2 false alarms both came from the Phoenix congestion that also breached the latency SLA. Most of the static false alarms came from New York's chronically lossy circuit and single-hour error spikes.

Recovery order for the simulated 6-incident event: Boston pharmacy (no failover, prescriptions halted, $3,193/h), then Dallas store ($4,114/h on LTE), Memphis DC ($3,898/h), Miami pharmacy, Phoenix and New York. A total of $14,212/h is at risk.

## What is simulated and what is real

- **Simulated, and labelled `dataLabel: "SIMULATED Statseeker-compatible telemetry"`**: the sites, carriers, contracts, fees, incidents, claims and telemetry. `data/statseeker/telemetry.json` is produced by a seeded generator (`telemetry-spec.json`, seed 4401). The test suite checks that the generator reproduces the committed file exactly.
- **Real**: the data model follows the Statseeker RESTful API v2.1 object structures (envelope `data.objects[]`, `cdt_device` fields `ping_rtt`, `ping_lost1`, `ping_lost2`, `ping_state`, `cdt_port` fields `InErrors`, `RxUtil`, timeseries `formats=vals` with `interval`), documented at [docs.statseeker.com RESTful API v2.1](https://docs.statseeker.com/v5-5-4/apir12/), and the 15-second ping polling rate documented in [Statseeker Ping Polling](https://docs.statseeker.com/reporting/ping-polling/). The weather and storm calls go to live Telegraph miner endpoints backed by Open-Meteo and US NWS data.
- A customer can pass their own Statseeker export (same envelope) and contracts in the request body. Results are then computed on their data.

## Commercial model

- **Subscription**: $4 per monitored circuit per month for continuous SLA reconciliation, the claim register and early warning. For example, 2,000 circuits cost $8,000/month.
- **Per assessment**: $0.25 per on-demand claim adjudication through Telegraph (agent-to-agent purchase). The compute cost is under $0.001 per run. External miner calls are the main variable cost and are capped at 6 per run.
- **Success fee (optional)**: 10% of credits recovered that the customer had not claimed.
- In this sample, 12 circuits yield $1,375 of unclaimed credit and $1,472.50 of incorrect claims avoided in one month. That is about $237 per circuit-month of identified value against a $4 fee. The value comes from scenarios built to exercise every rule, so a real estate will show a lower rate.

## Limitations

- The telemetry is hourly. Outage minutes come from `ping_state` transition timestamps, so availability is minute-accurate, but latency and loss use hourly means.
- Force majeure is adjudicated from the carrier notice in the incident record. Live weather calls describe current conditions only and do not prove a historical event.
- Prediction covers degradations with a measurable precursor. Sudden failures such as fibre cuts and power loss cannot be predicted from interface counters. Accuracy figures come from 9 simulated failures and are not a production benchmark.
- Revenue-at-risk figures use fixture assumptions per site. Customers should supply their own store, pharmacy and DC figures in `sites`.
- The engine does not yet call a live Statseeker server. Connecting one only requires pointing the same envelope at `GET /api/v2.1/cdt_device?fields=name,ping_rtt,ping_lost1,ping_lost2&formats=vals&interval=3600&timefilter=...`.
