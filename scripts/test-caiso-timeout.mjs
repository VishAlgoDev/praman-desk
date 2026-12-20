#!/usr/bin/env node
import assert from 'node:assert/strict';
import { fetchOasis, CAISO_BUDGET_MS, caisoBudgetMs, getLiveGridPowerPrice } from '../src/intelligence/grid-power-intelligence.mjs';

let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};
const elapsed = (t0) => Date.now() - t0;

ok(CAISO_BUDGET_MS > 0 && CAISO_BUDGET_MS <= 20000, `the default budget is bounded (${CAISO_BUDGET_MS}ms)`);

// A fetch that never settles except through the abort signal.
// AbortSignal.timeout uses an unref'd timer, so the fake fetch holds a ref'd one
// of its own; otherwise the test process can exit before the abort fires.
const hangingFetch = (url, opts = {}) => new Promise((_, reject) => {
  const guard = setTimeout(() => reject(new Error('test guard fired')), 5000);
  opts.signal?.addEventListener('abort', () => { clearTimeout(guard); reject(new Error('aborted')); });
});

let t0 = Date.now();
const hung = await fetchOasis('https://oasis.caiso.com/x', { deadline: Date.now() + 1200, fetchImpl: hangingFetch });
ok(hung === null, 'a hanging upstream returns null instead of waiting');
ok(elapsed(t0) < 2500, `the hanging call returns inside the budget (${elapsed(t0)}ms)`);

// The budget is read per call, so an env change after import must take effect.
delete process.env.CAISO_BUDGET_MS;
ok(caisoBudgetMs() === CAISO_BUDGET_MS, 'with no env override the default applies');
process.env.CAISO_BUDGET_MS = '2000';
ok(caisoBudgetMs() === 2000, 'the env override is read after import');
t0 = Date.now();
const dynamicAbort = await fetchOasis('https://oasis.caiso.com/x', { fetchImpl: hangingFetch });
ok(dynamicAbort === null, 'a call with no explicit deadline uses the env budget');
ok(elapsed(t0) >= 1800 && elapsed(t0) < 3200, `the call honours the env budget set after import (${elapsed(t0)}ms)`);
process.env.CAISO_BUDGET_MS = '1200';

// With enough budget left to start, the abort signal must end the attempt.
t0 = Date.now();
const aborted = await fetchOasis('https://oasis.caiso.com/x', { deadline: Date.now() + 2000, fetchImpl: hangingFetch });
ok(aborted === null, 'an aborted attempt returns null');
ok(elapsed(t0) >= 1800 && elapsed(t0) < 3200, `the abort fires at the deadline, not at a fixed 9.5s (${elapsed(t0)}ms)`);

// Retries must not outlive the deadline: a 1.5s budget cannot afford the 5.2s backoff.
let calls = 0;
const aupFetch = async () => {
  calls += 1;
  return { ok: true, arrayBuffer: async () => Buffer.from('Acceptable Use Policy Violation, retry after 5 seconds') };
};
t0 = Date.now();
const aup = await fetchOasis('https://oasis.caiso.com/x', { deadline: Date.now() + 1500, fetchImpl: aupFetch });
ok(aup === null, 'an Acceptable Use body is not treated as data');
ok(calls === 1, `no backoff is started that the budget cannot pay for (attempts=${calls})`);
ok(elapsed(t0) < 2500, `the refusal path returns inside the budget (${elapsed(t0)}ms)`);

// A real payload still comes back.
const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
const good = await fetchOasis('https://oasis.caiso.com/x', {
  deadline: Date.now() + 2000,
  fetchImpl: async () => ({ ok: true, arrayBuffer: async () => zip })
});
ok(good && good.ok === true, 'a ZIP payload is returned as data');
ok(Buffer.from(await good.arrayBuffer()).equals(zip), 'the payload is handed back unchanged');

// A budget below the 1.5s floor means no fetch is attempted, so this case is deterministic
// even when CAISO is fast: it always takes the unavailable path.
process.env.CAISO_BUDGET_MS = '1200';
const skipped = await getLiveGridPowerPrice({ hub: 'NP15', iso: 'CAISO', market: 'RTM' });
ok(skipped.verdict === 'LIVE_FEED_UNAVAILABLE', 'a budget below the floor yields an honest unavailable verdict');
ok(/CAISO/.test(skipped.summary), 'the unavailable message names CAISO');
ok(skipped.lmp_usd_per_mwh === null && skipped.confidence === 0, 'no synthetic price and zero confidence when nothing was read');

// End to end with a budget that allows a real fetch, so the happy path is exercised.
process.env.CAISO_BUDGET_MS = '6000';
t0 = Date.now();
const live = await getLiveGridPowerPrice({ hub: 'NP15', iso: 'CAISO', market: 'RTM' });
const took = elapsed(t0);
ok(took < 8000, `the CAISO intent answers inside 8s with a 6s budget (${took}ms)`);
ok(live?.ok === true ? Number(live.lmp_usd_per_mwh) > 0 : live?.verdict === 'LIVE_FEED_UNAVAILABLE', 'a returned price is positive, otherwise the verdict is honest');

console.log(`\n${pass}/${pass} CAISO timeout assertions passed`);
