#!/usr/bin/env node
/**
 * Build weather preference pairs from the Open-Meteo historical archive.
 *
 * Two things are recorded rather than smoothed over. The archive snaps a request to its own grid
 * point, so a row carries both the coordinates asked for and the grid point the reading actually
 * belongs to — writing only the requested ones would attribute a temperature to a place the data
 * never described. And the archive is reanalysis, not a forecast, so the text says archive.
 *
 * Usage:
 *   node scripts/build-evalpool-weather.mjs [--limit 300] [--out eval-data/verified/weather_archive_observations.jsonl]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';
import { wmoCondition } from './lib/wmo-weather-codes.mjs';

const API = 'https://archive-api.open-meteo.com/v1/archive';
const limit = Number(arg('--limit', '300'));
const out = arg('--out', 'eval-data/verified/weather_archive_observations.jsonl');
const START = arg('--start', '2025-06-01');
const DAYS = Number(arg('--days', '25'));

const CITIES = [
  { name: 'Berlin', lat: 52.52, lon: 13.41 },
  { name: 'London', lat: 51.51, lon: -0.13 },
  { name: 'Paris', lat: 48.86, lon: 2.35 },
  { name: 'Madrid', lat: 40.42, lon: -3.70 },
  { name: 'Rome', lat: 41.90, lon: 12.50 },
  { name: 'Cairo', lat: 30.04, lon: 31.24 },
  { name: 'Nairobi', lat: -1.29, lon: 36.82 },
  { name: 'Mumbai', lat: 19.08, lon: 72.88 },
  { name: 'Tokyo', lat: 35.68, lon: 139.69 },
  { name: 'Sydney', lat: -33.87, lon: 151.21 },
  { name: 'New York', lat: 40.71, lon: -74.01 },
  { name: 'Sao Paulo', lat: -23.55, lon: -46.63 }
];

const endDate = (() => {
  const d = new Date(`${START}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + DAYS - 1);
  return d.toISOString().slice(0, 10);
})();

const rows = [];
const skipped = [];
let requests = 0;
let alternate = 0;

for (const city of CITIES) {
  if (rows.length >= limit) break;
  const url = `${API}?latitude=${city.lat}&longitude=${city.lon}&start_date=${START}&end_date=${endDate}`
    + '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=UTC';
  let body;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    requests += 1;
    if (!res.ok) {
      skipped.push(`${city.name}: HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }
    body = await res.json();
  } catch (e) {
    skipped.push(`${city.name}: ${e.message}`);
    continue;
  }
  const daily = body.daily || {};
  const times = daily.time || [];
  const maxima = daily.temperature_2m_max || [];
  const minima = daily.temperature_2m_min || [];
  const precipitation = daily.precipitation_sum || [];
  const codes = daily.weather_code || [];
  const grid = `${body.latitude}, ${body.longitude}`;
  const elevation = body.elevation;
  const observedAt = iso();

  for (let i = 0; i < times.length; i += 1) {
    if (rows.length >= limit) break;
    const date = times[i];
    const tMax = maxima[i];
    const tMin = minima[i];
    if (tMax === null || tMax === undefined || tMin === null || tMin === undefined) continue;
    const rain = precipitation[i] ?? null;
    const code = codes[i] ?? null;
    const condition = code === null ? 'not reported' : wmoCondition(code);
    alternate += 1;
    const askMax = alternate % 2 === 1;
    rows.push(preferenceRow({
      intent: askMax ? 'WEATHER_CHECK_TEMPERATURE' : 'WEATHER_FORECAST_VERIFY_GENERAL',
      prompt: askMax
        ? `What was the observed daily maximum temperature in ${city.name} (${city.lat}, ${city.lon}) on ${date} according to the Open-Meteo historical archive?`
        : `Verify the recorded daily temperature range for ${city.name} (${city.lat}, ${city.lon}) on ${date} against the Open-Meteo historical archive.`,
      chosen: `${city.name} on ${date} in the Open-Meteo historical archive: daily maximum ${tMax} °C, daily minimum ${tMin} °C, `
        + `precipitation ${rain === null ? 'not reported' : `${rain} mm`}, condition ${condition}`
        + `${code === null ? '' : ` (WMO weather code ${code})`} `
        + `(requested ${city.lat}, ${city.lon}; archive grid point ${grid}, elevation ${elevation} m). Read at ${observedAt}.`,
      rejected: `The Open-Meteo historical archive holds no temperature reading for ${city.name} on ${date}, so it is unknown.`,
      provenance: {
        source_kind: 'openmeteo_archive',
        source_url: `${API}?latitude=${city.lat}&longitude=${city.lon}&start_date=${date}&end_date=${date}`
          + '&daily=temperature_2m_max,temperature_2m_min&timezone=UTC',
        derivation: url,
        observed_at: observedAt,
        response_sha256: sha256({ date, city: city.name, tMax, tMin, grid }),
        city: city.name,
        requested_lat: city.lat,
        requested_lon: city.lon,
        grid_lat: body.latitude,
        grid_lon: body.longitude,
        elevation_m: elevation,
        date,
        temperature_2m_max: tMax,
        temperature_2m_min: tMin,
        precipitation_mm: rain,
        weather_code: code,
        condition,
        unit: body.daily_units?.temperature_2m_max || '°C'
      }
    }));
  }
  await new Promise((r) => setTimeout(r, 400));
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

const byIntent = kept.reduce((acc, r) => ({ ...acc, [r.intent]: (acc[r.intent] || 0) + 1 }), {});
console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`by intent: ${JSON.stringify(byIntent)}`);
console.log(`requests: ${requests} (one per city, ${DAYS} days each, ${START} to ${endDate})`);
if (skipped.length) console.log(`skipped: ${skipped.slice(0, 3).join('; ')}`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
