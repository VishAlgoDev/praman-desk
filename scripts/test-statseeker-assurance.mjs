#!/usr/bin/env node
/**
 * Statseeker Service Assurance test suite (#44, #42, #39/#40).
 *   node scripts/test-statseeker-assurance.mjs              run all checks (includes live miner calls)
 *   node scripts/test-statseeker-assurance.mjs --offline    skip live external calls
 *   node scripts/test-statseeker-assurance.mjs --write-fixtures   regenerate data/statseeker/telemetry.json from the seeded spec
 * Exits non-zero on any failed assertion.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runStatseekerAssurance,
  assessServiceAssurance,
  predictReliability,
  prioritiseRecovery,
  generateSimulatedTelemetry,
  loadStatseekerFixtures
} from '../src/intelligence/statseeker-assurance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data', 'statseeker');
const args = new Set(process.argv.slice(2));

if (args.has('--write-fixtures')) {
  const t = generateSimulatedTelemetry();
  fs.writeFileSync(path.join(dataDir, 'telemetry.json'), JSON.stringify(t) + '\n');
  console.log(`wrote data/statseeker/telemetry.json (${fs.statSync(path.join(dataDir, 'telemetry.json')).size} bytes)`);
  process.exit(0);
}

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ''}`); }
}
const near = (a, b, tol = 0.005) => Math.abs(Number(a) - Number(b)) <= tol;

// ------------------------------------------------------------------ fixtures
console.log('\n[1] Fixtures');
const committed = JSON.parse(fs.readFileSync(path.join(dataDir, 'telemetry.json'), 'utf8'));
check('telemetry.json is reproducible from seeded spec', JSON.stringify(generateSimulatedTelemetry()) === JSON.stringify(committed));
const totalBytes = fs.readdirSync(dataDir).reduce((s, f) => s + fs.statSync(path.join(dataDir, f)).size, 0);
check(`fixtures < 1.5 MB (${(totalBytes / 1024).toFixed(0)} KB)`, totalBytes < 1.5 * 1024 * 1024);
const objTypes = committed.data.objects.map((o) => o.type);
check('Statseeker v2.1 envelope with cdt_device + cdt_port', committed.version === '2.1' && objTypes.includes('cdt_device') && objTypes.includes('cdt_port'));
check('12 devices x 720 hourly samples', committed.data.objects[0].data.length === 12 && committed.data.objects[0].data.every((d) => d.ping_rtt.vals.length === 720));

// ------------------------------------------------------------------ full run
console.log('\n[2] Full run (no external calls)');
const full = await runStatseekerAssurance({ mode: 'full', external: false });
check('ok', full.ok === true, full.error);
check('useCase STATSEEKER_44_SERVICE_ASSURANCE', full.useCase === 'STATSEEKER_44_SERVICE_ASSURANCE');
check('dataLabel', full.dataLabel === 'SIMULATED Statseeker-compatible telemetry');
check(`full mode < 2000 ms (${full.timing.totalMs} ms)`, full.timing.totalMs < 2000);
const sentences = full.summary.split(/(?<=\.)\s+/).filter(Boolean);
check(`summary has 3-5 sentences (${sentences.length})`, sentences.length >= 3 && sentences.length <= 5);

// ------------------------------------------------------------------ #44 claims
console.log('\n[3] #44 SLA claim adjudication');
const sla = full.results.sla;
const C = Object.fromEntries(sla.claims.map((c) => [c.claimId, c]));
check('C-1 VALID for $640.00 (Memphis fibre cut, 113 counted min)', C['C-1'].verdict === 'VALID' && near(C['C-1'].approvedCreditUsd, 640) && near(C['C-1'].countedClaimedMinutes, 113), JSON.stringify([C['C-1'].verdict, C['C-1'].approvedCreditUsd]));
check('C-2 INVALID: inside notified maintenance M-3', C['C-2'].verdict === 'INVALID' && C['C-2'].reasonCode === 'SCHEDULED_MAINTENANCE' && C['C-2'].reason.includes('M-3'), C['C-2'].reason);
check('C-3 INVALID: late filing (17.9 h after deadline)', C['C-3'].verdict === 'INVALID' && C['C-3'].reasonCode === 'LATE_FILING' && C['C-3'].reason.includes('17.9 h'), C['C-3'].reason);
check('C-4 PARTIALLY_VALID: $640 of $1,600 (130 min customer-caused INC-1008)', C['C-4'].verdict === 'PARTIALLY_VALID' && near(C['C-4'].approvedCreditUsd, 640) && near(C['C-4'].rejectedCreditUsd, 960) && near(C['C-4'].excludedClaimedMinutes, 130), JSON.stringify([C['C-4'].verdict, C['C-4'].approvedCreditUsd]));
check('C-5 INVALID: force majeure INC-1004 with carrier notice', C['C-5'].verdict === 'INVALID' && C['C-5'].reasonCode === 'FORCE_MAJEURE' && C['C-5'].reason.includes('INC-1004'));
check('C-6 VALID latency credit $110.00 (Phoenix congestion)', C['C-6'].verdict === 'VALID' && near(C['C-6'].approvedCreditUsd, 110) && C['C-6'].measured.latencyP95Ms > 60);
check('C-7 INVALID: no breach (availability above 99.9%)', C['C-7'].verdict === 'INVALID' && C['C-7'].reasonCode === 'NO_SLA_BREACH' && C['C-7'].measured.availabilityPct >= 99.9);
const c4Rows = C['C-4'].evidence;
check('C-4 evidence rows: 140 min COUNTED + 130 min EXCLUDED_CUSTOMER_CAUSED with sources',
  c4Rows.some((r) => r.classification === 'COUNTED' && near(r.minutes, 140, 0.1) && r.sources.includes('incident:INC-1007')) &&
  c4Rows.some((r) => r.classification === 'EXCLUDED_CUSTOMER_CAUSED' && near(r.minutes, 130, 0.1) && r.sources.includes('incident:INC-1008')));
check('C-2 evidence cites maintenance:M-3 with timestamps', C['C-2'].evidence.some((r) => r.sources.includes('maintenance:M-3') && r.start && r.end && r.minutes === 210));
check('every claim has reason and recommendation', sla.claims.every((c) => c.reason && c.recommendation));
check('C-1 recommendation names amount, carrier and clause', /\$640\.00/.test(C['C-1'].recommendation) && /Bluepeak/.test(C['C-1'].recommendation) && /§7\.2/.test(C['C-1'].recommendation), C['C-1'].recommendation);

console.log('\n[4] #44 measured SLA and recoverable credit');
const circ = Object.fromEntries(sla.circuits.map((c) => [c.circuitId, c.months[0]]));
check('Memphis availability 99.7384%', near(circ['CIR-BPC-MEM-01'].availabilityPct, 99.7384, 0.0001));
check('Columbus availability 99.6749% (customer minutes removed)', near(circ['CIR-BPC-COL-02'].availabilityPct, 99.6749, 0.0001) && near(circ['CIR-BPC-COL-02'].excludedMinutes, 130));
check('Atlanta 100% after maintenance exclusion', circ['CIR-MCS-ATL-031'].availabilityPct === 100 && near(circ['CIR-MCS-ATL-031'].excludedMinutes, 210));
check('Reno M-2 short notice (24 h < 120 h) is NOT excluded', circ['CIR-BPC-REN-03'].countedDownMinutes === 75 && sla.circuits.find((c) => c.circuitId === 'CIR-BPC-REN-03').maintenanceNoticeIssues.some((m) => m.recordId === 'M-2'));
check('NYC packet-loss breach detected', circ['CIR-NWF-NYC-133'].breaches.packet_loss === true);
const t = sla.totals;
check(`totals: claimed $2,862.50, approved $1,390.00 (${t.claimedUsd}/${t.approvedUsd})`, near(t.claimedUsd, 2862.5) && near(t.approvedUsd, 1390));
check(`unclaimed recoverable $1,375.00, forfeited $110.00 (${t.recoverableUnclaimedUsd}/${t.forfeitedUsd})`, near(t.recoverableUnclaimedUsd, 1375) && near(t.forfeitedUsd, 110));
check('Denver credit marked FORFEITED', sla.recoverableCredits.some((r) => r.circuitId === 'CIR-NWF-DEN-052' && r.status === 'FORFEITED'));
check('unclaimed credits carry "File claim for $X with carrier citing clause"', sla.recoverableCredits.filter((r) => r.status === 'RECOVERABLE_UNCLAIMED').every((r) => /^File claim for \$[\d,.]+ with .+ citing MSA-[A-Z]+-2026 §/.test(r.recommendation)));

// ------------------------------------------------------------------ #42 predictive
console.log('\n[5] #42 Predictive reliability vs static thresholds');
const pr = full.results.predict;
const row = (name, s) => `  ${name.padEnd(18)} failures=${s.failures} detected=${s.detected} missed=${s.missed} falseAlarms=${s.falseAlarms} alerts=${s.alertsRaised} precision=${s.precision} recall=${s.recall} medianWarning=${s.medianWarningHours}h meanWarning=${s.meanWarningHours}h`;
console.log(row('trend detector', pr.trend));
console.log(row('static threshold', pr.staticThreshold));
for (const f of pr.trend.perFailure) {
  const s = pr.staticThreshold.perFailure.find((x) => x.incidentId === f.incidentId);
  console.log(`    ${f.incidentId} ${f.circuitId.padEnd(16)} ${f.cause.padEnd(18)} trend=${f.warningHours ?? 'missed'}${f.warningHours != null ? 'h' : ''} static=${s.warningHours ?? 'missed'}${s.warningHours != null ? 'h' : ''}`);
}
check('detected + missed = failures (both methods)', pr.trend.detected + pr.trend.missed === pr.trend.failures && pr.staticThreshold.detected + pr.staticThreshold.missed === pr.staticThreshold.failures);
check('9 unplanned, non-customer outages in ground truth', pr.trend.failures === 9);
check('trend detects at least as many failures as static', pr.trend.detected >= pr.staticThreshold.detected);
check('trend raises fewer false alarms than static', pr.trend.falseAlarms < pr.staticThreshold.falseAlarms);
check('sudden fibre cut INC-1006 is missed by trend (no precursor)', pr.trend.perFailure.find((f) => f.incidentId === 'INC-1006').detected === false);
check('Reno latency drift INC-1011 detected by trend, missed by static', pr.trend.perFailure.find((f) => f.incidentId === 'INC-1011').detected && !pr.staticThreshold.perFailure.find((f) => f.incidentId === 'INC-1011').detected);

// ------------------------------------------------------------------ #39/#40 prioritise
console.log('\n[6] #39/#40 Recovery prioritisation');
const pz = full.results.prioritise;
for (const r of pz.ranked) console.log(`    #${r.rank} ${r.incidentId} ${r.siteName.padEnd(28)} $${r.revenueAtRiskPerHourUsd.toFixed(2).padStart(9)}/h score=${r.priorityScore}${r.patientCareImpact ? ' patient-care' : ''}`);
check('rank 1 is OI-2 Boston pharmacy (Rx halted, no failover)', pz.ranked[0].incidentId === 'OI-2' && pz.ranked[0].patientCareImpact);
check('ranked by priorityScore descending', pz.ranked.every((r, i, a) => i === 0 || a[i - 1].priorityScore >= r.priorityScore));
check('inventory-only incident OI-6 ranks last', pz.ranked[pz.ranked.length - 1].incidentId === 'OI-6');

// ------------------------------------------------------------------ custom inputs & validation
console.log('\n[7] Custom inputs and validation');
const fx = loadStatseekerFixtures();
const custom = await runStatseekerAssurance({ mode: 'sla', external: false, claims: [{ claimId: 'X-1', circuitId: 'CIR-BPC-REN-03', period: '2026-11', breach: 'availability', claimedOutage: { start: '2026-11-28T20:00:00Z', end: '2026-11-28T20:45:00Z' }, claimedCreditUsd: 640, filedAt: '2026-12-02T09:00:00Z' }] });
check('custom claim X-1 (Reno) VALID $640', custom.ok && custom.results.sla.claims[0].verdict === 'VALID' && near(custom.results.sla.claims[0].approvedCreditUsd, 640), JSON.stringify(custom.results?.sla?.claims?.[0]?.reason || custom.error));
check('mode sla returns only sla results', custom.useCase === 'STATSEEKER_44_SERVICE_ASSURANCE' && !custom.results.predict && !custom.results.prioritise);
const relaxed = JSON.parse(JSON.stringify(fx.contracts.contracts));
relaxed.find((c) => c.contractId === 'MSA-BPC-2026').exclusions.scheduledMaintenance.minNoticeHours = 24;
const custContract = assessServiceAssurance({ contracts: relaxed });
check('custom contract (24 h notice) excludes Reno M-2: counted 45 min', custContract.circuits.find((c) => c.circuitId === 'CIR-BPC-REN-03').months[0].countedDownMinutes === 45);
const asJson = await runStatseekerAssurance({ mode: 'sla', external: false, claims: JSON.stringify(fx.records.claims.slice(0, 1)) });
check('claims accepted as JSON string (GET query)', asJson.ok && asJson.results.sla.claims.length === 1);
const badMode = await runStatseekerAssurance({ mode: 'bogus' });
check('bad mode -> ok:false status 400', badMode.ok === false && badMode.status === 400 && /mode must be one of/.test(badMode.error));
const badTel = await runStatseekerAssurance({ mode: 'sla', external: false, telemetry: { data: { objects: 'nope' } } });
check('malformed telemetry -> 400 with field', badTel.ok === false && badTel.status === 400 && badTel.field === 'telemetry.data.objects', badTel.error);
const badClaim = await runStatseekerAssurance({ mode: 'sla', external: false, claims: [{ claimId: 'Z', circuitId: 'CIR-BPC-MEM-01', period: '2026-11', breach: 'availability', claimedCreditUsd: 10 }] });
check('claim missing filedAt -> 400', badClaim.ok === false && badClaim.status === 400 && /filedAt/.test(badClaim.error), badClaim.error);
const badJson = await runStatseekerAssurance({ mode: 'sla', external: false, claims: '{not json' });
check('invalid JSON string -> 400', badJson.ok === false && badJson.status === 400);
const pOnly = predictReliability({});
const zOnly = prioritiseRecovery({});
check('exported functions callable standalone', pOnly.trend.failures === 9 && zOnly.ranked.length === 6);

// ------------------------------------------------------------------ external intelligence
if (!args.has('--offline')) {
  console.log('\n[8] External Telegraph miner intelligence (live, non-fatal for availability)');
  const live = await runStatseekerAssurance({ mode: 'full' });
  for (const r of live.receipts) console.log(`    ${r.kind.padEnd(13)} ${r.city.padEnd(8)} status=${r.status} ${r.latencyMs}ms ${r.ok ? (r.excerpt || '').slice(0, 90) : r.error}`);
  check('live run ok', live.ok === true);
  check('receipts recorded with url/status/latency', live.receipts.length > 0 && live.receipts.every((r) => r.url && 'status' in r && Number.isFinite(r.latencyMs)));
  check('each external call bounded by 4 s timeout', live.receipts.every((r) => r.latencyMs < 4500));
  const c5 = live.results.sla.claims.find((c) => c.claimId === 'C-5');
  check('C-5 carries external weather context and verdict unchanged', Array.isArray(c5.externalContext) && c5.verdict === 'INVALID');
  const dead = await runStatseekerAssurance({ mode: 'full', minerBaseUrl: 'https://127.0.0.1:9' });
  check('unreachable miner degrades gracefully (ok, failed receipts)', dead.ok === true && dead.receipts.every((r) => r.ok === false));
}

console.log(`\nSummary: ${full.summary}`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
