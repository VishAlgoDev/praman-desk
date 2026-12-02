#!/usr/bin/env node
/**
 * Poll Devnode miner validation states (stdout table).
 * Usage: node scripts/poll-devnode-miner.mjs [registrationId]
 */
const id = process.argv[2] || process.env.MINER_REGISTRATION_ID || JSON.parse((await import('node:fs')).readFileSync(new URL('../evidence/miner-registration-live.json', import.meta.url), 'utf8')).registrationId;
const url = `https://devnode.telegraphprotocol.com/api/miners/${id}`;
const res = await fetch(url, { headers: { Accept: 'application/json' } });
if (!res.ok) {
  console.error(`HTTP ${res.status} for ${url}`);
  process.exit(1);
}
const data = await res.json();
const m = data.miner || data;
const v = Array.isArray(m.validation) ? m.validation : [];
const tally = (s) => v.filter((x) => x.state === s).length;
const ts = new Date().toISOString();
console.log(`# Miner ${m.registration_id} @ ${ts}`);
console.log(`yaml: ${m.yaml_url?.split('/').slice(-2).join('/')}  warnings: ${m.warnings?.length ?? 0}`);
console.log(`approved: ${tally('approved')}  queued: ${tally('queued')}  rejected: ${tally('rejected')}  running: ${tally('running')}`);
const focus = ['VENDOR_VERIFY_GENERAL', 'WASH_TRADING_DETECTION_GENERAL', 'WEATHER_CHECK_TEMPERATURE', 'CVE_LOOKUP_CVSS'];
for (const intentId of focus) {
  const row = v.find((x) => x.intent_id === intentId);
  if (!row) continue;
  const score = row.passed != null ? `${row.passed}/${row.asked}` : '';
  console.log(`  ${intentId}: ${row.state}${row.position != null ? ` (#${row.position})` : ''} ${score}`.trim());
}
const rejected = v.filter((x) => x.state === 'rejected');
if (rejected.length) {
  console.log('rejected intents:');
  for (const row of rejected) {
    console.log(`  ${row.intent_id} ${row.passed}/${row.asked} @ ${row.decided_at || ''}`);
  }
}