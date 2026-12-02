/**
 * StatSeeker Network Operations — Commercial Use Cases #39–#41, #44
 * Retail / pharmacy SLA templates, outage root cause, SLA credit audit.
 */
import { lookupDnsRecords } from './catalog-expansion-intents.mjs';
import { lookupCveCvss } from './expansion-intents.mjs';
import { checkWeatherTemperature } from './comparator-market-intents.mjs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk.vercel.app)' };
const FETCH_MS = 4500;

function modeFromParams(params = {}) {
  const raw = String(params.mode || params.useCase || params.template || '').trim().toLowerCase();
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
  const domain = String(params.domain || 'praman-desk.vercel.app').trim();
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
  const domain = String(params.domain || 'portal.pharmacy-example.com').trim();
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
      verdict: coldChainBreachRisk || !dns.aOk ? 'ESCALATE_OPERATIONS' : 'WITHIN_TEMPLATE'
    },
    timestamp: new Date().toISOString()
  };
}

/** #41 — Multi-signal outage root cause (DNS + optional CVE on declared stack) */
async function runRootCause(params = {}) {
  const incidentId = String(params.incidentId || 'INC-2026-041').trim();
  const domain = String(params.domain || params.affectedHost || 'api.statseeker-example.com').trim();
  const cveId = String(params.cve || params.cveId || '').trim();
  const signals = [];
  const dns = await dnsHealthForDomain(domain);
  if (!dns.aOk) signals.push({ type: 'DNS_A_MISSING', weight: 0.45, detail: 'No A records resolved' });
  if (!dns.mxOk) signals.push({ type: 'DNS_MX_MISSING', weight: 0.15, detail: 'No MX records (email failover risk)' });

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
    recommendedPlaybook: primary === 'DNS_A_MISSING' ? 'FAILOVER_TO_SECONDARY_REGION' : 'PATCH_AND_ROLL_RESTART',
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
  if (mode === 'sla_credit') return runSlaCreditAudit(params);
  if (mode === 'root_cause') return runRootCause(params);
  if (mode === 'pharmacy') return runPharmacyTemplate(params);
  return runRetailTemplate(params);
}