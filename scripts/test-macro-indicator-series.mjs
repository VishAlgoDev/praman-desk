#!/usr/bin/env node
// Series selection for MACRO_ECONOMIC_INDICATOR_GENERAL. The HTTP boundary is stubbed with a fixed
// World Bank payload and a fixed FRED CSV; the code under test is the real handler.
//
// The bug these pin: a question about debt-to-GDP came back as US nominal GDP, and "federal funds
// rate" came back as nominal GDP too. Both were wrong answers presented as settled figures.
import { lookupMacroEconomicIndicator } from '../src/intelligence/catalog-expansion-intents.mjs';

let pass = 0;
function ok(cond, label) {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
}

const requested = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url);
  requested.push(u);
  if (u.includes('fredgraph.csv')) {
    return {
      ok: true,
      text: async () => 'DATE,FEDFUNDS\n2026-10-01,3.88\n2026-11-01,3.88\n'
    };
  }
  const indicator = decodeURIComponent(u.split('/indicator/')[1].split('?')[0]);
  return {
    ok: true,
    json: async () => ([
      { page: 1 },
      [{
        date: '2025',
        value: 117.61,
        indicator: { value: 'Central government debt, total (% of GDP)' },
        country: { value: 'United States' }
      }]
    ])
  };
};

try {
  const debt = await lookupMacroEconomicIndicator({ query: 'US debt to GDP ratio' });
  ok(debt.ok === true, `debt-to-GDP answers (${debt.ok})`);
  ok(debt.indicator === 'GC.DOD.TOTL.GD.ZS', `debt-to-GDP keeps its own series (${debt.indicator})`);
  ok(!requested.some((u) => u.includes('fredgraph')), 'debt-to-GDP does not borrow a FRED series');

  requested.length = 0;
  const fed = await lookupMacroEconomicIndicator({ query: 'What is the federal funds rate?' });
  ok(fed.indicator === 'FEDFUNDS', `"federal funds rate" resolves to FEDFUNDS (${fed.indicator})`);

  requested.length = 0;
  const uk = await lookupMacroEconomicIndicator({ query: 'How much did consumer prices rise in the UK?' });
  ok(uk.indicator === 'FP.CPI.TOTL.ZG', `plural "consumer prices" reads as inflation (${uk.indicator})`);
  ok(uk.country === 'GB', `the UK is not answered as the US (${uk.country})`);

  requested.length = 0;
  const cap = await lookupMacroEconomicIndicator({ query: 'Japan GDP per capita' });
  ok(cap.indicator === 'NY.GDP.PCAP.CD', `GDP per capita keeps its own series (${cap.indicator})`);

  const explicit = await lookupMacroEconomicIndicator({ indicator: 'CPI' });
  ok(explicit.ok === true && explicit.indicator === 'CPIAUCSL', `an explicit CPI request still reaches FRED (${explicit.indicator})`);
} finally {
  globalThis.fetch = realFetch;
}

console.log(`\n${pass}/${pass} macro indicator series checks passed`);
