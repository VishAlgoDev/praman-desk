/**
 * Partner use cases that were previously answered by a generic composite:
 *  #30 Tencent customer resolution, #31 Tencent insurance claims investigation, #33 Tencent security operations,
 *  #34/#35 ByteDance Coze plugin and international merchant intelligence.
 * Reached through POST /api/mission/tencent-suite and /api/mission/bytedance-suite with { "mode": "<id>" }.
 */
import crypto from 'node:crypto';
import { lookupCveCvss } from './expansion-intents.mjs';
import { money, lookupRegistryWithRetry } from './mission-summary.mjs';

const sha = (o) => '0x' + crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
const r2 = (n) => Number(Number(n).toFixed(2));

/** #30 — Billing-dispute resolution: pay what was delivered, refund the rest, cost per case. */
export async function runCustomerResolution(params = {}) {
  const cases = Array.isArray(params.cases) && params.cases.length ? params.cases : [
    { id: 'CASE-1001', customer: 'Northwind Retail', billedQty: 100, acceptedQty: 80, unitPriceUsd: 1000, complaint: 'Charged for 100 units, only 80 arrived intact' },
    { id: 'CASE-1002', customer: 'Contoso Foods', billedQty: 250, acceptedQty: 250, unitPriceUsd: 42, complaint: 'Disputes invoice, claims overbilling' },
    { id: 'CASE-1003', customer: 'Fabrikam Logistics', billedQty: 40, acceptedQty: 36, unitPriceUsd: 310, complaint: 'Four pallets rejected at dock' },
    { id: 'CASE-1004', customer: 'Adventure Works', billedQty: 12, acceptedQty: 12, unitPriceUsd: 899, complaint: 'Requests refund after 45 days of use' },
    { id: 'CASE-1005', customer: 'Tailspin Toys', billedQty: 500, acceptedQty: 455, unitPriceUsd: 8.5, complaint: 'Short shipment, 45 units missing' }
  ];
  const humanCostPerCaseUsd = Number(params.humanCostPerCaseUsd ?? 6.5);
  const signalCostUsd = 0.01;
  const rows = cases.map((c) => {
    const billedCents = Math.round(Number(c.billedQty) * Number(c.unitPriceUsd) * 100);
    const payableCents = Math.round(Number(c.acceptedQty) * Number(c.unitPriceUsd) * 100);
    const refundCents = Math.max(0, billedCents - payableCents);
    return {
      id: c.id,
      customer: c.customer,
      complaint: c.complaint,
      billedUsd: r2(billedCents / 100),
      payableUsd: r2(payableCents / 100),
      refundUsd: r2(refundCents / 100),
      resolution: refundCents > 0 ? 'REFUND_DELIVERY_SHORTFALL' : 'REJECT_DISPUTE_INVOICE_MATCHES_DELIVERY',
      reason: refundCents > 0
        ? `${c.billedQty - c.acceptedQty} of ${c.billedQty} units were not accepted; refund the difference at $${c.unitPriceUsd} per unit`
        : `all ${c.billedQty} billed units were accepted, so the invoice is correct`
    };
  });
  const refunds = rows.filter((r) => r.refundUsd > 0);
  const totalRefund = r2(rows.reduce((s, r) => s + r.refundUsd, 0));
  const out = {
    ok: true,
    useCase: 'TENCENT_30_CUSTOMER_RESOLUTION',
    cases: rows,
    totals: { cases: rows.length, refunded: refunds.length, rejected: rows.length - refunds.length, refundTotalUsd: totalRefund, praman: { costPerCaseUsd: signalCostUsd }, human: { costPerCaseUsd: humanCostPerCaseUsd } },
    timestamp: new Date().toISOString()
  };
  out.summary = `Resolved ${rows.length} billing disputes: ${refunds.length} refunded for ${money(totalRefund)} in total because the invoice billed more than was delivered, and ${rows.length - refunds.length} rejected because the invoice matched what was accepted. Cost per case is ${money(signalCostUsd)} versus an assumed ${money(humanCostPerCaseUsd)} for manual handling, ${money(r2((humanCostPerCaseUsd - signalCostUsd) * rows.length))} saved across these cases.`;
  out.dataLabel = 'SIMULATED cases: the five disputes are sample data (pass "cases" to use your own). The refund arithmetic is exact integer-cent math on billed versus accepted quantity. The $0.01 cost is the Telegraph signal price and $6.50 manual cost is an assumption you can override.';
  out.reportSha256 = sha(rows);
  return out;
}

async function geocode(place) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`, { signal: AbortSignal.timeout(6000) });
  const j = await r.json();
  const g = j?.results?.[0];
  return g ? { name: `${g.name}, ${g.admin1 || ''} ${g.country_code || ''}`.replace(/\s+/g, ' ').trim(), lat: g.latitude, lon: g.longitude } : null;
}

async function observedWeather(place, date) {
  const g = await geocode(place);
  if (!g) return null;
  const d0 = new Date(`${date}T00:00:00Z`);
  const dm = (n) => new Date(d0.getTime() + n * 86400000).toISOString().slice(0, 10);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${g.lat}&longitude=${g.lon}&start_date=${dm(-1)}&end_date=${dm(1)}&daily=wind_gusts_10m_max,precipitation_sum&timezone=UTC`;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j = await r.json();
  const gusts = j?.daily?.wind_gusts_10m_max || [];
  const rain = j?.daily?.precipitation_sum || [];
  if (!gusts.length) return null;
  return { place: g.name, windowStart: dm(-1), windowEnd: dm(1), maxGustKmh: Math.max(...gusts.filter(Number.isFinite)), maxDailyRainMm: Math.max(...rain.filter(Number.isFinite)) };
}

/** #31 — Insurance claim investigation: check the claimed peril against observed weather, vendor and invoice. */
export async function runInsuranceClaims(params = {}, deps = {}) {
  const claims = Array.isArray(params.claims) && params.claims.length ? params.claims : [
    { id: 'CLM-7001', policyholder: 'Lone Star Warehousing', location: 'Houston', lossDate: '2024-05-16', peril: 'windstorm', claimedUsd: 18400, repairVendor: 'Siemens AG', parts: 11200, labour: 7200 },
    { id: 'CLM-7002', policyholder: 'Gulf Coast Imports', location: 'Houston', lossDate: '2024-03-02', peril: 'windstorm', claimedUsd: 24000, repairVendor: 'Siemens AG', parts: 12000, labour: 9000 },
    { id: 'CLM-7003', policyholder: 'Magnolia Cold Storage', location: 'Miami', lossDate: '2024-06-12', peril: 'flood', claimedUsd: 9500, repairVendor: 'Siemens AG', parts: 6500, labour: 3000 }
  ];
  const gustLimit = Number(params.windstormGustKmh ?? 50);
  const rainLimit = Number(params.floodRainMm ?? 40);
  const rows = [];
  for (const c of claims.slice(0, 8)) {
    const [obs, sanctions] = await Promise.all([
      observedWeather(c.location, c.lossDate).catch(() => null),
      typeof deps.screenSanctions === 'function' ? deps.screenSanctions({ name: c.repairVendor }).catch(() => null) : Promise.resolve(null)
    ]);
    const invoiceTotal = Number(c.parts) + Number(c.labour);
    const invoiceMatches = Math.abs(invoiceTotal - Number(c.claimedUsd)) < 0.01;
    const peril = String(c.peril).toLowerCase();
    let perilSupported = null;
    let evidence = 'No observed weather available for this location and date.';
    if (obs) {
      if (peril.includes('wind') || peril.includes('storm') || peril.includes('hail')) {
        perilSupported = obs.maxGustKmh >= gustLimit;
        evidence = `peak gust ${obs.maxGustKmh} km/h within one day of ${c.lossDate} (${perilSupported ? 'meets' : 'below'} the ${gustLimit} km/h damage threshold)`;
      } else if (peril.includes('flood') || peril.includes('rain')) {
        perilSupported = obs.maxDailyRainMm >= rainLimit;
        evidence = `peak daily rainfall ${obs.maxDailyRainMm} mm within one day of ${c.lossDate} (${perilSupported ? 'meets' : 'below'} the ${rainLimit} mm flood threshold)`;
      }
    }
    const vendorBlocked = sanctions && (sanctions.matched || sanctions.verdict === 'SANCTIONED' || sanctions.verdict === 'NEAR_MISS_REVIEW');
    const issues = [];
    if (perilSupported === false) issues.push('observed weather does not support the claimed peril');
    if (perilSupported === null) issues.push('weather evidence unavailable');
    if (!invoiceMatches) issues.push(`repair invoice parts + labour (${money(invoiceTotal)}) differs from the claimed ${money(c.claimedUsd)}`);
    if (vendorBlocked) issues.push('repair vendor is flagged on a sanctions list');
    const decision = issues.length === 0 ? 'PAY' : perilSupported === false || vendorBlocked ? 'DENY_OR_ESCALATE_TO_INVESTIGATOR' : 'REQUEST_MORE_EVIDENCE';
    rows.push({ id: c.id, policyholder: c.policyholder, location: obs?.place || c.location, lossDate: c.lossDate, peril: c.peril, claimedUsd: Number(c.claimedUsd), decision, evidence, issues, observed: obs });
  }
  const pay = rows.filter((r) => r.decision === 'PAY');
  const flagged = rows.filter((r) => r.decision !== 'PAY');
  const exposure = r2(flagged.reduce((s, r) => s + r.claimedUsd, 0));
  const out = {
    ok: true,
    useCase: 'TENCENT_31_INSURANCE_CLAIMS_INVESTIGATION',
    claims: rows,
    totals: { claims: rows.length, pay: pay.length, flagged: flagged.length, claimedUsd: r2(rows.reduce((s, r) => s + r.claimedUsd, 0)), exposureFlaggedUsd: exposure },
    timestamp: new Date().toISOString()
  };
  out.summary = `Investigated ${rows.length} claims against recorded weather: ${pay.length} can be paid and ${flagged.length}  flagged, holding ${money(exposure, 0)} of claimed losses. ${rows.map((r) => `${r.id} ${r.decision === 'PAY' ? 'pays' : 'is held'} (${r.evidence})`).join('; ')}.`;
  out.dataLabel = 'REAL: observed daily peak gust and rainfall for the loss location and date from the Open-Meteo historical archive, plus live sanctions screening of the repair vendor. SAMPLE claims: the three claims, policyholders and invoices are illustrative (pass "claims" to use your own). Peak gusts come from a 25 km reanalysis grid that understates local gusts, so the windstorm threshold is set at 50 km/h; thresholds are adjustable.';
  out.reportSha256 = sha(rows.map((r) => [r.id, r.decision]));
  return out;
}

/** #33 — Security operations: separate alerts that need paging from noise, using real CVSS and CISA KEV data. */
export async function runSecurityOps(params = {}) {
  const alerts = Array.isArray(params.alerts) && params.alerts.length ? params.alerts : [
    { id: 'ALERT-01', asset: 'api-gateway (internet-facing)', cve: 'CVE-2021-44228', internetFacing: true },
    { id: 'ALERT-02', asset: 'build-runner-7 (internal)', cve: 'CVE-2021-44228', internetFacing: false },
    { id: 'ALERT-03', asset: 'vpn-edge-2 (internet-facing)', cve: 'CVE-2024-3400', internetFacing: true },
    { id: 'ALERT-04', asset: 'wiki-1 (internal)', cve: 'CVE-2023-4863', internetFacing: false },
    { id: 'ALERT-05', asset: 'marketing-site (internet-facing)', cve: 'CVE-2022-22965', internetFacing: true },
    { id: 'ALERT-06', asset: 'printer-vlan (internal)', cve: 'CVE-2019-0708', internetFacing: false }
  ];
  const t0 = Date.now();
  const rows = await Promise.all(alerts.slice(0, 12).map(async (a) => {
    const cve = await lookupCveCvss({ cve: a.cve, query: a.cve }).catch(() => null);
    const score = Number(cve?.cvss_score ?? cve?.cvss_base_score);
    const kev = Boolean(cve?.cisa_kev);
    const naivePage = Number.isFinite(score) && score >= 7;
    const genuine = Boolean(a.internetFacing) && (kev || score >= 9);
    return { id: a.id, asset: a.asset, cve: a.cve, cvss: Number.isFinite(score) ? score : null, knownExploited: kev, internetFacing: Boolean(a.internetFacing), pageOnCall: genuine, naiveRule: naivePage ? 'PAGE' : 'IGNORE', priority: genuine ? 'P1_PAGE_NOW' : kev ? 'P2_PATCH_WITHIN_48H' : score >= 7 ? 'P3_PATCH_THIS_WEEK' : 'P4_BACKLOG', description: String(cve?.description || '').slice(0, 140) };
  }));
  const naivePages = rows.filter((r) => r.naiveRule === 'PAGE').length;
  const pages = rows.filter((r) => r.pageOnCall).length;
  const out = {
    ok: true,
    useCase: 'TENCENT_33_SECURITY_OPERATIONS',
    alerts: rows,
    totals: { alerts: rows.length, pagedOnCall: pages, pagedByCvssOnlyRule: naivePages, pagesAvoided: naivePages - pages },
    latencyMs: Date.now() - t0,
    timestamp: new Date().toISOString()
  };
  out.summary = `Of ${rows.length} security alerts, ${pages} need an on-call page now: internet-facing assets exposed to a critical or CISA-listed actively exploited vulnerability (${rows.filter((r) => r.pageOnCall).map((r) => `${r.cve} on ${r.asset.split(' ')[0]}`).join(', ') || 'none'}). A CVSS-only rule would page ${naivePages}, so ${naivePages - pages} pages are avoided without ignoring any patch work. Enrichment of all ${rows.length} alerts took ${out.latencyMs} ms.`;
  out.dataLabel = 'REAL: CVSS scores, descriptions and CISA Known Exploited Vulnerabilities status are fetched live for each CVE. SAMPLE alerts: the assets and exposure flags are illustrative (pass "alerts" with your own CVE ids and internetFacing flags).';
  out.reportSha256 = sha(rows.map((r) => [r.id, r.priority]));
  return out;
}

/** #35 — International merchant intelligence before listing; #34 — Coze plugin manifest to call it. */
export async function runMerchantIntel(params = {}, deps = {}) {
  const merchants = Array.isArray(params.merchants) && params.merchants.length ? params.merchants : [
    { name: 'Siemens AG', country: 'DE', url: 'https://siemens.com' },
    { name: 'Hangzhou Hikvision Digital Technology', country: 'CN', url: 'https://hikvision.com' },
    { name: 'Rolex Outlet Discount Store', country: 'HK', url: 'http://rolex-outlet-discount.top' }
  ];
  const rows = [];
  for (const m of merchants.slice(0, 10)) {
    const [sanctions, registry, url] = await Promise.all([
      typeof deps.screenSanctions === 'function' ? deps.screenSanctions({ name: m.name }).catch(() => null) : null,
      typeof deps.lookupCorporateRegistry === 'function' ? lookupRegistryWithRetry(deps.lookupCorporateRegistry, { company: m.name, jurisdiction: m.country }).catch(() => null) : null,
      typeof deps.scanUrlVerdict === 'function' && m.url ? deps.scanUrlVerdict({ question: `Is ${m.url} safe?`, url: m.url }).catch(() => null) : null
    ]);
    const sanctioned = Boolean(sanctions && (sanctions.matched || sanctions.verdict === 'SANCTIONED'));
    const near = Boolean(sanctions && sanctions.verdict === 'NEAR_MISS_REVIEW');
    const unsafe = Boolean(url && (url.safe === false));
    const registered = Boolean(registry?.found);
    const reasons = [];
    if (sanctioned) reasons.push('on a sanctions list');
    if (near) reasons.push('name closely matches a sanctions entry');
    if (unsafe) reasons.push('storefront URL flagged unsafe');
    if (!registered) reasons.push('no legal-entity registration found');
    const decision = sanctioned || unsafe ? 'BLOCK_LISTING' : near || !registered ? 'MANUAL_REVIEW' : 'APPROVE_LISTING';
    rows.push({ merchant: m.name, country: m.country, url: m.url, decision, reasons, lei: registry?.lei || registry?.registration_id || null, sanctionsVerdict: sanctions?.verdict || null, urlVerdict: url?.verdict || null });
  }
  const count = (d) => rows.filter((r) => r.decision === d).length;
  const out = {
    ok: true,
    useCase: 'BYTEDANCE_35_INTERNATIONAL_MERCHANT_INTELLIGENCE',
    merchants: rows,
    totals: { merchants: rows.length, approved: count('APPROVE_LISTING'), review: count('MANUAL_REVIEW'), blocked: count('BLOCK_LISTING'), costPerMerchantUsd: 0.03 },
    cozePlugin: {
      name: 'praman_merchant_intel',
      description: 'Vet an international merchant (sanctions, legal-entity registry, storefront safety) before a listing goes live.',
      auth: 'none',
      openapi: { method: 'POST', url: 'https://praman-desk-live.vercel.app/api/mission/bytedance-suite', requestBody: { mode: '35', merchants: [{ name: 'string', country: 'ISO-3166 alpha-2', url: 'https://...' }] }, responseFields: ['summary', 'merchants[].decision', 'merchants[].reasons', 'totals'] },
      mcp: 'https://praman-desk-live.vercel.app/api/mcp'
    },
    timestamp: new Date().toISOString()
  };
  out.summary = `Vetted ${rows.length} international merchants before listing: ${count('APPROVE_LISTING')} approved, ${count('MANUAL_REVIEW')} sent to review and ${count('BLOCK_LISTING')} blocked. ${rows.filter((r) => r.decision !== 'APPROVE_LISTING').map((r) => `${r.merchant} (${r.country}): ${r.reasons.join(', ')}`).join('; ') || 'No merchant needs action.'}. Each check costs about $0.03.`;
  out.dataLabel = 'REAL: live OFAC/EU/UN sanctions screening, GLEIF legal-entity lookup and storefront URL safety check per merchant. SAMPLE merchants: the three merchants are illustrative, including a deliberately suspicious storefront; pass "merchants" to vet your own. The cozePlugin block is the integration spec for a Coze plugin (#34); Coze itself was not called.';
  out.reportSha256 = sha(rows.map((r) => [r.merchant, r.decision]));
  return out;
}
