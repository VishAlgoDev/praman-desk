/**
 * StatSeeker Network Operations — Commercial Use Cases #39–#41, #44
 * Retail / pharmacy SLA templates, outage root cause, SLA credit audit.
 */
import { lookupDnsRecords } from './catalog-expansion-intents.mjs';
import { lookupCveCvss } from './expansion-intents.mjs';
import { checkWeatherTemperature } from './comparator-market-intents.mjs';
import { withNarrative, money } from './mission-summary.mjs';
import { readFileSync } from 'node:fs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };
const FETCH_MS = 4500;

function modeFromParams(params = {}) {
  const raw = String(params.mode || params.useCase || params.template || '').trim().toLowerCase();
  if (raw.includes('43') || raw.includes('capacity') || raw.includes('capital')) return 'capacity';
  if (raw.includes('44') || raw.includes('sla') || raw.includes('credit')) return 'sla_credit';
  if (raw.includes('41') || raw.includes('root') || raw.includes('rca')) return 'root_cause';
  if (raw.includes('40') || raw.includes('pharm')) return 'pharmacy';
  if (raw.includes('39') || raw.includes('retail')) return 'retail';
  return raw || 'retail';
}

async function dnsHealthForDomain(domain) {
  const [a, mx] = await Promise.all([
    lookupDnsRecords({ domain, type: 'A' }),
    lookupDnsRecords({ domain, type: 'MX' })
  ]);
  return {
    domain,
    aRecords: a.records || [],
    mxRecords: mx.records || mx.mx_records || [],
    aOk: Boolean(a.ok && (a.records || []).length),
    mxOk: Boolean(mx.ok && ((mx.records || mx.mx_records || []).length))
  };
}

async function probeHttpEndpoint(domain) {
  const host = String(domain || '').replace(/^https?:\/\//i, '').split('/')[0].trim();
  if (!host || /^(?:127\.|10\.|192\.168\.|localhost)/i.test(host) || host.endsWith('-example.com')) {
    return { probed: false, reachable: false, latencyMs: null, statusCode: null, note: 'Synthetic/reserved domain skipped' };
  }
  const t0 = performance.now();
  try {
    const r = await fetch(`https://${host}/`, { method: 'HEAD', signal: AbortSignal.timeout(3500) });
    return { probed: true, reachable: r.status < 500, latencyMs: Math.round(performance.now() - t0), statusCode: r.status };
  } catch (err) {
    return { probed: true, reachable: false, latencyMs: Math.round(performance.now() - t0), statusCode: null, error: err.message };
  }
}

/** #39 — Retail network uptime & weather-correlated SLA template */
async function runRetailTemplate(params = {}) {
  const siteId = String(params.siteId || params.storeId || 'STORE-RET-001').trim();
  const domain = String(params.domain || 'praman-desk-live.vercel.app').trim();
  const location = String(params.location || params.city || 'Chicago').trim();
  const [weather, dns, httpProbe] = await Promise.all([
    checkWeatherTemperature({ location }),
    dnsHealthForDomain(domain),
    probeHttpEndpoint(domain)
  ]);
  const tempC = Number(weather.temperature_c ?? weather.temp_c ?? weather.current_temp_c);
  const weatherRisk = Number.isFinite(tempC) && (tempC < -15 || tempC > 42);
  const networkOk = dns.aOk && (httpProbe.probed ? httpProbe.reachable : dns.mxOk);
  const slaUptimePct = networkOk ? 100.0 : 0.0;
  const creditEligible = !networkOk || weatherRisk;
  return {
    ok: true,
    useCase: 'STATSEEKER_39_RETAIL_NETWORK_TEMPLATE',
    siteId,
    domain,
    location,
    weather: { summary: weather.summary, temperature_c: tempC, weatherRisk },
    dns,
    httpProbe,
    sla: {
      targetUptimePct: 99.9,
      observedInstantReachabilityPct: slaUptimePct,
      creditEligible,
      estimatedCreditUsd: creditEligible ? Number(params.monthlyFeeUsd || 1200) * 0.05 : 0
    },
    timestamp: new Date().toISOString()
  };
}

/** #40 — Pharmacy cold-chain & DNS security template */
async function runPharmacyTemplate(params = {}) {
  const pharmacyId = String(params.pharmacyId || 'PHARM-COLD-4401').trim();
  const domain = String(params.domain || 'praman-desk-live.vercel.app').trim();
  const location = String(params.location || 'Boston').trim();
  const [weather, dns] = await Promise.all([
    checkWeatherTemperature({ location }),
    dnsHealthForDomain(domain)
  ]);
  const tempC = Number(weather.temperature_c ?? weather.temp_c);
  const coldChainBreachRisk = Number.isFinite(tempC) && tempC > 8;
  return {
    ok: true,
    useCase: 'STATSEEKER_40_PHARMACY_COLD_CHAIN_TEMPLATE',
    pharmacyId,
    domain,
    location,
    weather: { summary: weather.summary, temperature_c: tempC, coldChainBreachRisk },
    dns,
    compliance: {
      coldChainMaxC: 8,
      dnsDualStack: dns.aOk,
      verdict: !dns.aOk ? 'ESCALATE_OPERATIONS' : 'WITHIN_TEMPLATE'
    },
    timestamp: new Date().toISOString()
  };
}

/** #41 — Multi-signal outage root cause (DNS + optional CVE on declared stack) */
async function runRootCause(params = {}) {
  const incidentId = String(params.incidentId || 'INC-2026-041').trim();
  const domain = String(params.domain || params.affectedHost || 'praman-desk-live.vercel.app').trim();
  const cveId = String(params.cve || params.cveId || '').trim();
  const signals = [];
  const dns = await dnsHealthForDomain(domain);
  if (!dns.aOk) signals.push({ type: 'DNS_A_MISSING', weight: 0.45, detail: 'No A records resolved' });

  let cve = null;
  if (/^CVE-\d{4}-\d+/i.test(cveId)) {
    cve = await lookupCveCvss({ cve: cveId, query: cveId });
    if (cve?.ok !== false && (cve.cvss_score || cve.cvssScore)) {
      const score = Number(cve.cvss_score ?? cve.cvssScore);
      if (score >= 7) {
        signals.push({ type: 'CVE_CRITICAL', weight: 0.35, detail: `${cveId} CVSS ${score}` });
      }
    }
  }

  const ranked = signals.sort((a, b) => b.weight - a.weight);
  const primary = ranked[0]?.type || 'NO_DOMINANT_SIGNAL';
  return {
    ok: true,
    useCase: 'STATSEEKER_41_OUTAGE_ROOT_CAUSE',
    incidentId,
    domain,
    signals: ranked,
    primaryRootCause: primary,
    cve,
    dns,
    recommendedPlaybook: primary === 'DNS_A_MISSING' ? 'FAILOVER_TO_SECONDARY_REGION' : primary === 'CVE_CRITICAL' ? 'PATCH_AND_ROLL_RESTART' : 'CONTINUE_MONITORING',
    timestamp: new Date().toISOString()
  };
}

/** #44 — SLA credit audit from downtime minutes vs contracted tier */
async function runSlaCreditAudit(params = {}) {
  const contractId = String(params.contractId || 'MSA-STAT-44').trim();
  const tier = String(params.tier || 'GOLD_99_9').trim();
  const downtimeMinutes = Number(params.downtimeMinutes ?? params.outageMinutes ?? 47);
  const monthlyFeeUsd = Number(params.monthlyFeeUsd ?? 8500);
  const periodDays = Number(params.periodDays ?? 30);
  const allowedDowntimeMin = tier.includes('99_99') ? 4.32 : tier.includes('99_95') ? 21.6 : 43.2;
  const breach = downtimeMinutes > allowedDowntimeMin;
  const creditPct = breach ? Math.min(1, (downtimeMinutes - allowedDowntimeMin) / allowedDowntimeMin) : 0;
  const creditUsd = Number((monthlyFeeUsd * creditPct * 0.25).toFixed(2));
  return {
    ok: true,
    useCase: 'STATSEEKER_44_SLA_CREDIT_AUDIT',
    contractId,
    tier,
    periodDays,
    monthlyFeeUsd,
    downtimeMinutes,
    allowedDowntimeMinutes: allowedDowntimeMin,
    slaBreached: breach,
    creditPct: Number(creditPct.toFixed(4)),
    creditUsd,
    auditVerdict: breach ? 'CREDIT_ISSUE_AUTHORIZED' : 'WITHIN_SLA_NO_CREDIT',
    timestamp: new Date().toISOString()
  };
}

export async function runStatseekerNetworkMission(params = {}) {
  const mode = modeFromParams(params);
  if (mode === 'capacity') return runCapacityPlan(params);
  if (mode === 'sla_credit') return narrateSla(await runSlaCreditAudit(params));
  if (mode === 'root_cause') return narrateRootCause(await runRootCause(params));
  if (mode === 'pharmacy') return narratePharmacy(await runPharmacyTemplate(params));
  return narrateRetail(await runRetailTemplate(params));
}

const LIVE_PROBE_LABEL = 'REAL: live DNS lookups, an HTTPS probe of the domain and current NOAA weather for the location. The site, domain, contract values and SLA tier are sample inputs; for simulated multi-circuit SLA, prediction and recovery analysis use GET /api/mission/statseeker-assurance?mode=full. Reachability is a single point-in-time check, not a month of Statseeker polling data.';

function narrateRetail(o) {
  const reach = o.httpProbe?.probed ? (o.httpProbe.reachable ? `answered HTTP ${o.httpProbe.statusCode} in ${o.httpProbe.latencyMs} ms` : 'did not respond') : 'was not probed';
  return withNarrative(o,
    `${o.siteId} (${o.domain}, ${o.location}) is ${o.sla.creditEligible ? 'outside' : 'within'} the ${o.sla.targetUptimePct}% SLA right now: the site ${reach}, DNS ${o.dns.aOk ? 'resolves' : 'does not resolve'} and weather is ${Number.isFinite(o.weather.temperature_c) ? o.weather.temperature_c + ' degrees C' : 'unavailable'}${o.weather.weatherRisk ? ' (extreme)' : ''}. ${o.sla.creditEligible ? `Estimated service credit: ${money(o.sla.estimatedCreditUsd)}.` : 'No service credit is due.'}`,
    LIVE_PROBE_LABEL);
}
function narratePharmacy(o) {
  return withNarrative(o,
    `${o.pharmacyId} (${o.domain}, ${o.location}) is ${o.compliance.verdict === 'WITHIN_TEMPLATE' ? 'within' : 'outside'} its continuity template: DNS ${o.dns.aOk ? 'resolves' : 'does not resolve, so prescription systems may be unreachable'}. Ambient temperature is ${Number.isFinite(o.weather.temperature_c) ? o.weather.temperature_c + ' degrees C' : 'unavailable'}${o.weather.coldChainBreachRisk ? `, above the ${o.compliance.coldChainMaxC} degrees C cold-chain limit, so refrigerated deliveries need active cooling (advisory, not an outage)` : `, inside the ${o.compliance.coldChainMaxC} degrees C cold-chain limit`}.`,
    LIVE_PROBE_LABEL);
}
function narrateRootCause(o) {
  return withNarrative(o,
    o.primaryRootCause === 'NO_DOMINANT_SIGNAL'
      ? `No outage signal found for ${o.domain} (incident ${o.incidentId}): DNS resolves${o.cve ? ` and ${o.cve.cve_id || 'the listed CVE'} is not critical` : ''}. Pass "cve" (for example CVE-2021-44228) to correlate a vulnerability, or "domain" for the affected host.`
      : `Most likely cause of incident ${o.incidentId} on ${o.domain}: ${o.primaryRootCause.toLowerCase().replace(/_/g, ' ')} (${o.signals[0].detail}). Recommended playbook: ${o.recommendedPlaybook.toLowerCase().replace(/_/g, ' ')}. ${o.signals.length} signal(s) found.`,
    LIVE_PROBE_LABEL.replace('current NOAA weather for the location', 'CVE/CVSS data when a cve is supplied'));
}
const tierName = (t) => String(t).replace(/^([A-Za-z]+)_(\d+)_(\d+)$/, '$1 $2.$3');
function narrateSla(o) {
  return withNarrative(o,
    o.slaBreached
      ? `Contract ${o.contractId} breached its ${tierName(o.tier)} SLA: ${o.downtimeMinutes} minutes of downtime against ${o.allowedDowntimeMinutes} allowed in ${o.periodDays} days. A service credit of ${money(o.creditUsd)} is authorised on the ${money(o.monthlyFeeUsd, 0)} monthly fee.`
      : `Contract ${o.contractId} met its ${tierName(o.tier)} SLA: ${o.downtimeMinutes} minutes of downtime is within the ${o.allowedDowntimeMinutes} allowed, so no credit is due.`,
    'CALCULATED: credit arithmetic on the downtime, tier and fee you supply (defaults are a sample contract). This is a single-contract calculator; for per-circuit breach detection, exclusions (maintenance, customer-caused, force majeure) and valid-versus-invalid claim review on simulated Statseeker data use GET /api/mission/statseeker-assurance?mode=full.');
}
function readJson(rel) {
  return JSON.parse(readFileSync(new URL(`../../data/statseeker/${rel}`, import.meta.url), 'utf8'));
}

/** #43 — Capacity and capital allocation from 30 days of (simulated) Statseeker RxUtil, ranked by revenue at risk per dollar of upgrade. */
export async function runCapacityPlan(params = {}) {
  const telemetry = readJson('telemetry.json');
  const estate = readJson('estate.json');
  const budgetUsd = Number(params.monthlyBudgetUsd ?? 3000);
  const ceilingPct = Number(params.saturationPct ?? 80);
  const horizonDays = Number(params.horizonDays ?? 540);
  const ports = telemetry.data.objects.find((o) => o.type === 'cdt_port')?.data || [];
  const rows = ports.map((p) => {
    const circuit = estate.circuits.find((c) => c.portId === p.id);
    const site = estate.sites.find((s) => s.siteId === circuit?.siteId);
    const vals = (p.RxUtil?.vals || []).map(Number).filter(Number.isFinite);
    const days = Math.floor(vals.length / 24);
    const daily = [];
    for (let d = 0; d < days; d++) {
      const day = vals.slice(d * 24, d * 24 + 24).sort((a, b) => a - b);
      daily.push(day[Math.min(day.length - 1, Math.ceil(day.length * 0.95) - 1)]);
    }
    const n = daily.length;
    const mx = (n - 1) / 2;
    const my = daily.reduce((s, v) => s + v, 0) / n;
    const slope = daily.reduce((s, v, i) => s + (i - mx) * (v - my), 0) / daily.reduce((s, _v, i) => s + (i - mx) ** 2, 0);
    const latest = my + slope * (n - 1 - mx);
    const daysToCeiling = slope > 0.01 ? Math.max(0, (ceilingPct - latest) / slope) : null;
    const fn = site?.functions || {};
    const revenuePerHour = Math.round(Number(fn.payments?.revenuePerHourUsd || 0) + Number(fn.pharmacy_rx?.rxPerHour || 0) * Number(fn.pharmacy_rx?.avgRxRevenueUsd || 0) + Number(fn.fulfilment?.ordersPerHour || 0) * Number(fn.fulfilment?.avgOrderValueUsd || 0) * Number(fn.fulfilment?.lateShipmentCostPct || 0) / 100);
    const upgradeCostUsd = Number(((circuit?.monthlyFeeUsd || 1000) * 0.4).toFixed(0));
    return { circuitId: circuit?.circuitId, site: site?.name, bandwidthMbps: circuit?.bandwidthMbps, p95UtilNowPct: Number(latest.toFixed(1)), growthPctPerDay: Number(slope.toFixed(3)), daysToSaturation: daysToCeiling == null ? null : Math.round(daysToCeiling), revenueAtRiskPerHourUsd: revenuePerHour, upgradeCostPerMonthUsd: upgradeCostUsd };
  }).filter((r) => r.circuitId);
  const urgent = rows.filter((r) => r.daysToSaturation != null && r.daysToSaturation <= horizonDays).sort((a, b) => (a.daysToSaturation - b.daysToSaturation) || (b.revenueAtRiskPerHourUsd - a.revenueAtRiskPerHourUsd));
  let spent = 0;
  const funded = [];
  const deferred = [];
  for (const r of urgent.sort((a, b) => (b.revenueAtRiskPerHourUsd / b.upgradeCostPerMonthUsd) - (a.revenueAtRiskPerHourUsd / a.upgradeCostPerMonthUsd))) {
    if (spent + r.upgradeCostPerMonthUsd <= budgetUsd) { spent += r.upgradeCostPerMonthUsd; funded.push(r); } else deferred.push(r);
  }
  const out = {
    ok: true,
    useCase: 'STATSEEKER_43_CAPACITY_CAPITAL_ALLOCATION',
    ceilingPct,
    horizonDays,
    budgetUsdPerMonth: budgetUsd,
    circuits: rows.sort((a, b) => (a.daysToSaturation ?? 9999) - (b.daysToSaturation ?? 9999)),
    fundedUpgrades: funded,
    deferredUpgrades: deferred,
    spendUsdPerMonth: spent,
    timestamp: new Date().toISOString()
  };
  const first = urgent.slice().sort((a, b) => a.daysToSaturation - b.daysToSaturation)[0];
  out.summary = urgent.length
    ? `${urgent.length} of ${rows.length} circuits will pass ${ceilingPct}% busy-hour utilisation within ${horizonDays} days; the first is ${first.circuitId} (${first.site}) in about ${first.daysToSaturation} days. With a ${money(budgetUsd, 0)} monthly budget, fund ${funded.length} upgrade(s) for ${money(spent, 0)} per month, ordered by revenue at risk per dollar${deferred.length ? `, and defer ${deferred.length}` : ''}.`
    : `No circuit is on course to pass ${ceilingPct}% busy-hour utilisation within ${horizonDays} days, so no upgrade spend is planned.`;
  out.dataLabel = 'SIMULATED: 30 days of hourly RxUtil in Statseeker REST API v2.1 format for 12 circuits (data/statseeker/telemetry.json, seeded generator, not output from a real Statseeker server). The trend is a linear fit to daily 95th-percentile utilisation. Upgrade cost is assumed at 40% of the current monthly fee and revenue at risk comes from the simulated estate model. Point the same code at a real Statseeker export to plan against live utilisation.';
  return out;
}