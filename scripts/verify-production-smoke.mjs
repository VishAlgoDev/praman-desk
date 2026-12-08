/**
 * Post-deploy smoke against https://praman-desk-live.vercel.app (exit 0 = all pass).
 */
import { readFileSync } from 'node:fs';
const ACTIVE_REG_ID = Number(JSON.parse(readFileSync(new URL('../evidence/miner-registration-live.json', import.meta.url), 'utf8')).registrationId);
const BASE = process.env.PRAMAN_PROD_URL || 'https://praman-desk-live.vercel.app';

const checks = [
  { path: '/', expect: 200 },
  { path: '/desks', expect: 200 },
  { path: '/docs', expect: 200 },
  { path: '/api/health', expect: 200, json: (j) => j.ok && j.minerId === ACTIVE_REG_ID },
  { path: '/api/mission/ecosystem-directory', expect: 200, json: (j) => j.ok && (j.total || j.items?.length || 0) >= 58 },
  { path: '/api/miner/gas-price?chain=ethereum', expect: 200, json: (j) => j.intent === 'GAS_PRICE_GENERAL' },
  { path: '/api/miner/weather-check?query=London', expect: 200, json: (j) => (j.temperature ?? j.temp_c) != null },
  { path: '/api/miner/wash-trading?subject=WETH%2FUSDC', expect: 200, json: (j) => j.intent === 'WASH_TRADING_DETECTION_GENERAL' && j.chain === 'ethereum' }
];

async function main() {
  let fail = 0;
  for (const c of checks) {
    const url = BASE + c.path;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      let ok = res.status === c.expect;
      if (ok && c.json) {
        const j = await res.json();
        ok = Boolean(c.json(j));
      }
      console.log(ok ? '✅' : '❌', c.path, res.status);
      if (!ok) fail++;
    } catch (e) {
      console.log('❌', c.path, e.message);
      fail++;
    }
  }
  if (fail) {
    console.error(`Production smoke: ${fail} failed`);
    process.exit(1);
  }
  console.log('Production smoke: all passed');
}

main();