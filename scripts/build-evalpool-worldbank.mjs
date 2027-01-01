#!/usr/bin/env node
/**
 * Build MACRO_ECONOMIC_INDICATOR_GENERAL preference pairs from World Bank WDI data.
 *
 * Each chosen side is one observation as published: country, indicator, year and the value,
 * copied without rounding, with the dataset's own last-updated stamp. A GDP figure is exact as
 * published, and reformatting it would be an edit to the record.
 *
 * Two ways in, because the World Bank's own endpoint starts refusing an IP that asks more than
 * once from the same address:
 *   --via api       one request per country and indicator against api.worldbank.org
 *   --via dbnomics  the same WDI series through api.db.nomics.world, six requests in total
 * Rows built the second way say so in the text and in provenance, since the value reached us
 * through DBnomics rather than directly.
 *
 * Usage:
 *   node scripts/build-evalpool-worldbank.mjs [--via dbnomics|api] [--limit 300]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';

const WB = 'https://api.worldbank.org/v2';
const DBN = 'https://api.db.nomics.world/v22';
const YEARS = arg('--years', '2015:2023');
const via = arg('--via', 'api');
const limit = Number(arg('--limit', '300'));
const out = arg('--out', 'eval-data/verified/macro_economic_indicator.jsonl');

const COUNTRY_SETS = {
  primary: ['USA', 'GBR', 'DEU', 'FRA', 'JPN', 'CHN', 'IND', 'BRA', 'CAN', 'AUS', 'ZAF', 'MEX'],
  extra: ['KOR', 'ITA', 'ESP', 'NLD', 'SWE', 'POL', 'TUR', 'IDN', 'SAU', 'ARG', 'NGA', 'EGY'],
  extra2: ['VNM', 'THA', 'MYS', 'PHL', 'COL', 'CHL', 'PER', 'ROU', 'CZE', 'PRT', 'GRC', 'ISR']
};
const COUNTRIES = COUNTRY_SETS[arg('--country-set', 'primary')] || COUNTRY_SETS.primary;
const ISO2 = {
  USA: 'US', GBR: 'GB', DEU: 'DE', FRA: 'FR', JPN: 'JP', CHN: 'CN', IND: 'IN', BRA: 'BR', CAN: 'CA', AUS: 'AU', ZAF: 'ZA', MEX: 'MX',
  KOR: 'KR', ITA: 'IT', ESP: 'ES', NLD: 'NL', SWE: 'SE', POL: 'PL', TUR: 'TR', IDN: 'ID', SAU: 'SA', ARG: 'AR', NGA: 'NG', EGY: 'EG',
  VNM: 'VN', THA: 'TH', MYS: 'MY', PHL: 'PH', COL: 'CO', CHL: 'CL', PER: 'PE', ROU: 'RO', CZE: 'CZ', PRT: 'PT', GRC: 'GR', ISR: 'IL'
};
const INDICATOR_SETS = {
  primary: [
    { id: 'NY.GDP.MKTP.CD', label: 'GDP (current US$)' },
    { id: 'FP.CPI.TOTL.ZG', label: 'inflation, consumer prices (annual %)' },
    { id: 'SP.POP.TOTL', label: 'population, total' },
    { id: 'SL.UEM.TOTL.ZS', label: 'unemployment, total (% of labour force, modelled ILO estimate)' },
    { id: 'SP.DYN.LE00.IN', label: 'life expectancy at birth, total (years)' }
  ],
  // A second set, so a later batch asks about series the earlier batches never named.
  extra: [
    { id: 'NY.GDP.PCAP.CD', label: 'GDP per capita (current US$)' },
    { id: 'NE.EXP.GNFS.ZS', label: 'exports of goods and services (% of GDP)' },
    { id: 'SP.DYN.CBRT.IN', label: 'birth rate, crude (per 1,000 people)' },
    { id: 'AG.LND.FRST.ZS', label: 'forest area (% of land area)' },
    { id: 'EG.ELC.ACCS.ZS', label: 'access to electricity (% of population)' }
  ]
};
const INDICATORS = INDICATOR_SETS[arg('--indicator-set', 'primary')] || INDICATOR_SETS.primary;
const [FROM_YEAR, TO_YEAR] = YEARS.split(':').map(Number);

const rows = [];
const skipped = [];
const seenObservation = new Set();
let requests = 0;

function addRow({ countryLabel, iso3, indicator, year, value, observedAt, lastUpdated, sourceKind, sourceUrl, derivation, payload }) {
  const key = `${iso3}/${indicator.id}/${year}`;
  if (seenObservation.has(key) || rows.length >= limit) return;
  seenObservation.add(key);
  const viaDbnomics = sourceKind === 'dbnomics_wdi';
  rows.push(preferenceRow({
    intent: 'MACRO_ECONOMIC_INDICATOR_GENERAL',
    prompt: `What was ${indicator.label} for ${countryLabel} in ${year} according to the World Bank?`,
    chosen: `${countryLabel} (${iso3}), ${indicator.label} in ${year}: ${value} `
      + `(World Bank WDI indicator ${indicator.id}${viaDbnomics ? ', retrieved through DBnomics' : ''}). `
      + `Dataset last updated ${lastUpdated}. Read at ${observedAt}.`,
    rejected: `The World Bank publishes no value for ${countryLabel} in ${year} on ${indicator.label}, so it is unknown.`,
    provenance: {
      source_kind: sourceKind,
      source_url: sourceUrl,
      derivation,
      observed_at: observedAt,
      response_sha256: sha256(payload),
      indicator_id: indicator.id,
      country_iso3: iso3,
      year,
      value,
      dataset_last_updated: lastUpdated
    }
  }));
}

async function buildViaApi() {
  let refused = 0;
  for (const iso3 of COUNTRIES) {
    for (const indicator of INDICATORS) {
      if (rows.length >= limit) break;
      // date= alone is the pattern this API answers; per_page with a date range returns a WAF page.
      const url = `${WB}/country/${ISO2[iso3]}/indicator/${indicator.id}?format=json&date=${YEARS}`;
      let body;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
        requests += 1;
        if (res.status !== 200) {
          refused += 1;
          skipped.push(`${iso3}/${indicator.id}: HTTP ${res.status}`);
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        body = await res.json();
      } catch (e) {
        skipped.push(`${iso3}/${indicator.id}: ${e.message}`);
        continue;
      }
      if (!Array.isArray(body) || !Array.isArray(body[1])) {
        skipped.push(`${iso3}/${indicator.id}: unexpected payload`);
        continue;
      }
      const [meta, observations] = body;
      const observedAt = iso();
      for (const obs of observations) {
        if (obs.value === null || obs.value === undefined) continue;
        addRow({
          countryLabel: obs.country?.value || iso3,
          iso3,
          indicator,
          year: obs.date,
          value: obs.value,
          observedAt,
          lastUpdated: meta?.lastupdated || 'unknown',
          sourceKind: 'worldbank_api',
          sourceUrl: `${WB}/country/${ISO2[iso3]}/indicator/${indicator.id}?format=json&date=${obs.date}`,
          derivation: url,
          payload: obs
        });
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    if (rows.length >= limit) break;
  }
  return refused;
}

async function buildViaDbnomics() {
  const metaRes = await fetch(`${DBN}/datasets/WB/WDI`, { signal: AbortSignal.timeout(45000) });
  requests += 1;
  if (!metaRes.ok) throw new Error(`DBnomics dataset metadata answered HTTP ${metaRes.status}`);
  const metaDoc = (await metaRes.json()).datasets?.docs?.[0];
  const labels = metaDoc?.dimensions_values_labels?.country || {};

  for (const indicator of INDICATORS) {
    if (rows.length >= limit) break;
    const dims = JSON.stringify({ indicator: [indicator.id], country: COUNTRIES });
    const url = `${DBN}/series/WB/WDI?dimensions=${encodeURIComponent(dims)}&observations=1&limit=50`;
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    requests += 1;
    if (!res.ok) {
      skipped.push(`${indicator.id}: HTTP ${res.status}`);
      continue;
    }
    const body = await res.json();
    const observedAt = iso();
    for (const series of body.series?.docs || []) {
      const iso3 = series.dimensions?.country;
      const periods = series.period || [];
      const values = series.value || [];
      for (let i = 0; i < periods.length; i += 1) {
        const year = Number(periods[i]);
        const value = values[i];
        if (year < FROM_YEAR || year > TO_YEAR) continue;
        if (value === null || value === undefined) continue;
        addRow({
          countryLabel: labels[iso3] || iso3,
          iso3,
          indicator,
          year: periods[i],
          value,
          observedAt,
          lastUpdated: series.indexed_at || 'unknown',
          sourceKind: 'dbnomics_wdi',
          sourceUrl: `${DBN}/series/WB/WDI/${series.series_code}?observations=1`,
          derivation: url,
          payload: { series_code: series.series_code, year: periods[i], value }
        });
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return 0;
}

let refused = 0;
try {
  refused = via === 'dbnomics' ? await buildViaDbnomics() : await buildViaApi();
} catch (e) {
  console.error(`build failed: ${e.message}`);
  process.exitCode = 1;
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

console.log(`wrote ${kept.length} rows to ${out} via ${via}`);
console.log(`requests: ${requests} | refused: ${refused} | countries: ${COUNTRIES.length} | indicators: ${INDICATORS.length} | years: ${YEARS}`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (skipped.length) console.log(`skipped ${skipped.length}: ${skipped.slice(0, 3).join('; ')}`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
