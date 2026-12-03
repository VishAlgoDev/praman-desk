/**
 * NVIDIA industrial use cases #26 (predictive maintenance), #27 (visual inspection), #28 (physical AI mission).
 * POST /api/mission/nvidia-industrial  { "mode": "predictive-maintenance" | "visual-inspection" | "physical-ai", "seed": 26 }
 *
 * #26 and #27 score competing methods against a SIMULATED fleet/line with known ground truth, so accuracy,
 * missed failures, false alarms and savings are measurable and reproducible from the seed.
 * #28 uses LIVE weather and sanctions data to decide whether an autonomous mission may start.
 */
import crypto from 'node:crypto';
import { checkWeatherTemperature } from './comparator-market-intents.mjs';
import { money } from './mission-summary.mjs';

function rng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rand) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
const sha = (o) => '0x' + crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
const r2 = (n) => Number(n.toFixed(2));

/** #26 — Predictive maintenance on a simulated vibration fleet. */
export function runPredictiveMaintenance(params = {}) {
  const seed = Number(params.seed ?? 26);
  const machines = Math.min(500, Math.max(10, Number(params.machines ?? 60)));
  const days = 90;
  const samplesPerDay = 4;
  const downtimeCostUsd = Number(params.unplannedDowntimeCostUsd ?? 48000);
  const plannedRepairCostUsd = Number(params.plannedRepairCostUsd ?? 6000);
  const inspectionCostUsd = Number(params.falseAlarmInspectionCostUsd ?? 400);
  const rand = rng(seed);
  const thresholdMmS = 4.5;
  const failures = [];
  const fleet = [];
  for (let m = 0; m < machines; m++) {
    const fails = rand() < 0.25;
    const failDay = fails ? 25 + rand() * 60 : null;
    const leadDays = 8 + rand() * 6;
    const series = [];
    for (let i = 0; i < days * samplesPerDay; i++) {
      const day = i / samplesPerDay;
      let v = 2 + 0.25 * gauss(rand);
      if (fails && day > failDay - leadDays && day <= failDay) v += 0.35 * Math.exp(((day - (failDay - leadDays)) / leadDays) * 2.6) * 1.0;
      if (!fails && rand() < 0.0004) v += 3.2 + rand();
      if (fails && day <= failDay - leadDays && rand() < 0.0004) v += 3.2 + rand();
      series.push(Math.max(0.2, v));
    }
    fleet.push({ fails, failDay, series });
    if (fails) failures.push(failDay);
  }

  const detectThreshold = (s) => s.findIndex((v) => v > thresholdMmS);
  const detectTrend = (s) => {
    const hist = [];
    let e = s[0];
    let run = 0;
    for (let i = 0; i < s.length; i++) {
      e = 0.9 * e + 0.1 * s[i];
      hist.push(e);
      const rising = i >= 8 && e > hist[i - 8] + 0.12;
      run = e > 2.6 && rising ? run + 1 : 0;
      if (run >= 3) return i;
    }
    return -1;
  };
  const score = (detector) => {
    let caught = 0, missed = 0, falseAlarms = 0;
    const leads = [];
    for (const f of fleet) {
      const idx = detector(f.series);
      const alarmDay = idx >= 0 ? idx / samplesPerDay : null;
      if (f.fails) {
        const lead = alarmDay == null ? null : f.failDay - alarmDay;
        if (lead != null && lead >= 0.5 && lead <= 21) { caught++; leads.push(lead); } else { missed++; if (alarmDay != null) falseAlarms++; }
      } else if (alarmDay != null) falseAlarms++;
    }
    const savings = caught * (downtimeCostUsd - plannedRepairCostUsd) - falseAlarms * inspectionCostUsd;
    const sorted = leads.sort((a, b) => a - b);
    return {
      failuresCaught: caught,
      failuresMissed: missed,
      falseAlarms,
      recallPct: failures.length ? r2((caught / failures.length) * 100) : null,
      medianWarningHours: sorted.length ? Math.round(sorted[Math.floor(sorted.length / 2)] * 24) : null,
      netSavingsUsd: r2(savings)
    };
  };
  const staticThreshold = score(detectThreshold);
  const trend = score(detectTrend);
  const report = {
    ok: true,
    useCase: 'NVIDIA_26_PREDICTIVE_MAINTENANCE',
    seed,
    fleet: { machines, trueFailures: failures.length, horizonDays: days, readingsPerMachine: days * samplesPerDay },
    assumptions: { unplannedDowntimeCostUsd: downtimeCostUsd, plannedRepairCostUsd, falseAlarmInspectionCostUsd: inspectionCostUsd, staticAlarmMmS: thresholdMmS, validWarningWindow: '12 hours to 21 days before failure' },
    results: { staticThreshold, trendPredictor: trend },
    improvement: {
      extraFailuresCaught: trend.failuresCaught - staticThreshold.failuresCaught,
      falseAlarmsAvoided: staticThreshold.falseAlarms - trend.falseAlarms,
      extraNetSavingsUsd: r2(trend.netSavingsUsd - staticThreshold.netSavingsUsd)
    },
    timestamp: new Date().toISOString()
  };
  report.summary = `On a simulated fleet of ${machines} machines (${failures.length} real failures in ${days} days), the trend predictor caught ${trend.failuresCaught} failures with ${trend.falseAlarms} false alarms and a ${trend.medianWarningHours ?? 'n/a'} hour median warning, against ${staticThreshold.failuresCaught} caught and ${staticThreshold.falseAlarms} false alarms for a fixed vibration threshold. Net saving is ${money(trend.netSavingsUsd, 0)} versus ${money(staticThreshold.netSavingsUsd, 0)}, using ${money(downtimeCostUsd, 0)} per unplanned stop and ${money(plannedRepairCostUsd, 0)} per planned repair.`;
  report.dataLabel = 'SIMULATED: vibration telemetry is generated from the seed, with failures and noise bursts known in advance, so every result can be reproduced and scored against ground truth. Costs are stated assumptions you can override. Replace the generator with your own historian export to score real equipment.';
  report.reportSha256 = sha({ seed, machines, results: report.results });
  return report;
}

/** #27 — Visual inspection with independent second-opinion routing on a simulated production line. */
export function runVisualInspection(params = {}) {
  const seed = Number(params.seed ?? 27);
  const parts = Math.min(20000, Math.max(100, Number(params.parts ?? 2000)));
  const defectRate = Number(params.defectRate ?? 0.04);
  const escapeCostUsd = Number(params.escapedDefectCostUsd ?? 250);
  const scrapCostUsd = Number(params.falseRejectCostUsd ?? 20);
  const reviewCostUsd = Number(params.secondOpinionCostUsd ?? 0.4);
  const reviewerAccuracy = Number(params.secondOpinionAccuracy ?? 0.97);
  const lowBand = 0.3;
  const highBand = 0.8;
  const rand = rng(seed);
  let defects = 0;
  const a = { escapes: 0, falseRejects: 0, cost: 0 };
  const b = { escapes: 0, falseRejects: 0, cost: 0, reviewed: 0 };
  for (let i = 0; i < parts; i++) {
    const bad = rand() < defectRate;
    if (bad) defects++;
    const score = Math.min(1, Math.max(0, (bad ? 0.74 : 0.2) + 0.17 * gauss(rand)));
    const rejectA = score >= 0.5;
    if (bad && !rejectA) { a.escapes++; a.cost += escapeCostUsd; }
    if (!bad && rejectA) { a.falseRejects++; a.cost += scrapCostUsd; }
    let rejectB;
    if (score >= highBand) rejectB = true;
    else if (score <= lowBand) rejectB = false;
    else {
      b.reviewed++;
      b.cost += reviewCostUsd;
      const correct = rand() < reviewerAccuracy;
      rejectB = correct ? bad : !bad;
    }
    if (bad && !rejectB) { b.escapes++; b.cost += escapeCostUsd; }
    if (!bad && rejectB) { b.falseRejects++; b.cost += scrapCostUsd; }
  }
  const res = (x) => ({ ...x, cost: undefined, defectsShipped: x.escapes, goodPartsScrapped: x.falseRejects, escapeRatePct: defects ? r2((x.escapes / defects) * 100) : 0, totalCostUsd: r2(x.cost) });
  const modelOnly = res(a);
  const withSecondOpinion = res(b);
  withSecondOpinion.secondOpinionsRequested = b.reviewed;
  delete modelOnly.escapes; delete modelOnly.falseRejects; delete withSecondOpinion.escapes; delete withSecondOpinion.falseRejects; delete modelOnly.cost; delete withSecondOpinion.cost; delete withSecondOpinion.reviewed;
  const saved = r2(modelOnly.totalCostUsd - withSecondOpinion.totalCostUsd);
  const report = {
    ok: true,
    useCase: 'NVIDIA_27_VISUAL_INSPECTION',
    seed,
    line: { parts, defectiveParts: defects, defectRatePct: r2((defects / parts) * 100) },
    assumptions: { escapedDefectCostUsd: escapeCostUsd, falseRejectCostUsd: scrapCostUsd, secondOpinionCostUsd: reviewCostUsd, secondOpinionAccuracy: reviewerAccuracy, autoPassBelow: lowBand, autoRejectAbove: highBand, modelOnlyRejectsAt: 0.5 },
    results: { modelOnly, withSecondOpinion },
    savingsUsd: saved,
    timestamp: new Date().toISOString()
  };
  report.summary = `On a simulated line of ${parts.toLocaleString('en-US')} parts (${defects} defective), routing uncertain detections to an independent second opinion cut defects shipped from ${modelOnly.defectsShipped} to ${withSecondOpinion.defectsShipped} and good parts scrapped from ${modelOnly.goodPartsScrapped} to ${withSecondOpinion.goodPartsScrapped}. It requested ${withSecondOpinion.secondOpinionsRequested} second opinions (${r2((withSecondOpinion.secondOpinionsRequested / parts) * 100)}% of parts), and total cost fell from ${money(modelOnly.totalCostUsd, 0)} to ${money(withSecondOpinion.totalCostUsd, 0)} (saving ${money(saved, 0)}).`;
  report.dataLabel = 'SIMULATED: no camera images are processed. Detector confidence scores are generated from the seed for good and defective parts with overlapping distributions, and the second opinion is modelled at the stated accuracy. Costs are assumptions you can override. Feed in your own detector scores to measure a real line.';
  report.reportSha256 = sha({ seed, parts, results: report.results });
  return report;
}

/** #28 — Physical AI: buy missing intelligence before an autonomous mission starts, then apply safety policy. */
export async function runPhysicalAiMission(params = {}, deps = {}) {
  const site = String(params.location || params.site || 'Rotterdam').trim();
  const operator = String(params.operator || 'Siemens AG').trim();
  const missionType = String(params.mission || 'Drone inspection of port storage tanks').trim();
  const maxWindKmh = Number(params.maxWindKmh ?? 30);
  const maxPrecipMm = Number(params.maxPrecipitationMm ?? 1);
  const budgetUsd = Number(params.budgetUsd ?? 0.05);
  const pricePerSignalUsd = 0.01;
  const weather = await checkWeatherTemperature({ location: site }).catch((e) => ({ ok: false, error: e.message }));
  const sanctions = typeof deps.screenSanctions === 'function' ? await deps.screenSanctions({ name: operator }).catch(() => null) : null;
  const wind = Number(weather?.wind_speed_kmh);
  const precip = Number(weather?.precipitation_mm ?? 0);
  const haveWeather = Number.isFinite(wind);
  const missing = [];
  if (!haveWeather) missing.push('current weather');
  if (!sanctions) missing.push('operator sanctions status');
  const purchases = [
    { signal: 'weather conditions', source: 'NOAA METAR + Open-Meteo', costUsd: pricePerSignalUsd, obtained: haveWeather },
    { signal: 'operator sanctions screening', source: 'OFAC / EU / UN lists', costUsd: pricePerSignalUsd, obtained: Boolean(sanctions) }
  ];
  const spent = r2(purchases.filter((p) => p.obtained).length * pricePerSignalUsd);
  const reasons = [];
  if (haveWeather && wind > maxWindKmh) reasons.push(`wind ${wind} km/h exceeds the ${maxWindKmh} km/h limit`);
  if (haveWeather && precip > maxPrecipMm) reasons.push(`precipitation ${precip} mm exceeds the ${maxPrecipMm} mm limit`);
  if (sanctions && (sanctions.matched || sanctions.verdict === 'SANCTIONED' || sanctions.verdict === 'NEAR_MISS_REVIEW')) reasons.push(`operator ${operator} is flagged on a sanctions list`);
  if (spent > budgetUsd) reasons.push(`intelligence spend ${money(spent)} exceeds the ${money(budgetUsd)} budget`);
  const decision = missing.length ? 'HOLD_MISSING_INTELLIGENCE' : reasons.length ? 'NO_GO' : 'GO';
  const report = {
    ok: true,
    useCase: 'NVIDIA_28_PHYSICAL_AI_MISSION',
    mission: missionType,
    site,
    operator,
    decision,
    safetyPolicy: { maxWindKmh, maxPrecipitationMm: maxPrecipMm, sanctionsClear: true, intelligenceBudgetUsd: budgetUsd },
    intelligence: {
      weather: haveWeather ? { windKmh: wind, precipitationMm: precip, temperatureC: weather.temperature_c, description: weather.weather_description, station: weather.station, observedAt: weather.observed_at } : null,
      operatorSanctions: sanctions ? { verdict: sanctions.verdict, matched: Boolean(sanctions.matched) } : null
    },
    purchases,
    intelligenceSpendUsd: spent,
    blockingReasons: missing.length ? missing.map((m) => `missing ${m}`) : reasons,
    timestamp: new Date().toISOString()
  };
  report.summary = decision === 'GO'
    ? `Mission cleared: "${missionType}" at ${site} may start. Wind is ${wind} km/h (limit ${maxWindKmh}), precipitation ${precip} mm (limit ${maxPrecipMm}), and operator ${operator} is clear on sanctions lists. The agent bought 2 intelligence signals for ${money(spent)} against a ${money(budgetUsd)} budget before acting.`
    : decision === 'NO_GO'
      ? `Mission stopped: "${missionType}" at ${site} must not start because ${reasons.join(' and ')}. The agent spent ${money(spent)} on intelligence before acting, which avoided launching into unsafe or non-compliant conditions.`
      : `Mission on hold: ${missing.join(' and ')} could not be obtained, so the safety policy cannot be evaluated and the agent does not act.`;
  report.dataLabel = 'REAL: current weather at the site (NOAA METAR and Open-Meteo) and live OFAC/EU/UN sanctions screening of the operator. The mission, thresholds and $0.01 per-signal price are example policy inputs; no robot or drone is dispatched.';
  report.reportSha256 = sha({ site, decision, reasons, wind, precip });
  return report;
}

export async function runNvidiaIndustrial(params = {}, deps = {}, ucId = null) {
  const m = String(params.mode || '').toLowerCase();
  const id = ucId || (/28|physical|mission|robot|drone/.test(m) ? 28 : /27|visual|inspect|vision|defect/.test(m) ? 27 : 26);
  if (id === 28) return runPhysicalAiMission(params, deps);
  if (id === 27) return runVisualInspection(params);
  return runPredictiveMaintenance(params);
}
