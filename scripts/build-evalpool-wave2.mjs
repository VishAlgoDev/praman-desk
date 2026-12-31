#!/usr/bin/env node
/**
 * Build a second batch of EvalPool rows for the eight intents whose first batch drew no
 * rejection, into eval-data/verified-wave2/.
 *
 * The first batch stays exactly as submitted. Each builder here reads a period or a page range
 * the first batch never touched, so the prompts cannot collide: FX months 7 to 12 back, the
 * Open-Meteo archive for April 2025, NVD publication days 130 to 250 back, GLEIF pages 3 to 5,
 * the extra country set in the World Bank WDI, and OFAC entries after the first 320.
 *
 * Every row is built from a fetched record and carries truth equal to its chosen side, which is
 * what the pool compares a miner answer against. Nothing here is written by hand.
 *
 * Usage:
 *   node scripts/build-evalpool-wave2.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT_DIR = 'eval-data/verified-wave2';
const WAVE1_DIR = 'eval-data/verified';

const BATCHES = [
  {
    file: 'fx_reference_rates.jsonl',
    script: 'scripts/build-evalpool-fx.mjs',
    args: ['--months', '6', '--offset-months', '6', '--limit', '400'],
    note: 'ECB reference rates for months 7 to 12 back'
  },
  {
    file: 'weather_archive_observations.jsonl',
    script: 'scripts/build-evalpool-weather.mjs',
    args: ['--start', '2025-04-01', '--days', '40', '--limit', '480'],
    note: 'Open-Meteo archive, 2025-04-01 to 2025-05-10'
  },
  {
    file: 'cve_lookup_cvss.jsonl',
    script: 'scripts/build-evalpool-nvd.mjs',
    args: ['--window-days', '120', '--window-offset-days', '130', '--pages', '3', '--limit', '300'],
    note: 'NVD publication days 130 to 250 back'
  },
  {
    file: 'corporate_registry_lookup_general.jsonl',
    script: 'scripts/build-evalpool-gleif.mjs',
    args: ['--page-start', '3', '--pages', '3', '--limit', '150'],
    note: 'GLEIF active LEI pages 3 to 5'
  },
  {
    file: 'macro_economic_indicator.jsonl',
    script: 'scripts/build-evalpool-worldbank.mjs',
    args: ['--country-set', 'extra', '--years', '2015:2023', '--limit', '300'],
    note: 'World Bank WDI, extra country set'
  },
  {
    file: 'sanctions_screening_match.jsonl',
    script: 'scripts/build-evalpool-ofac.mjs',
    args: ['--offset', '320', '--limit', '320'],
    note: 'OFAC snapshot entries after the first 320'
  }
];

const readRows = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

function run(batch) {
  const out = path.join(OUT_DIR, batch.file);
  // Wave 2 is derived material, so a rerun rebuilds the file instead of appending to it. The
  // builders dedupe against eval-data/verified, which is what keeps this batch disjoint from it.
  rmSync(out, { force: true });
  const res = spawnSync(process.execPath, [batch.script, ...batch.args, '--out', out], { encoding: 'utf8', timeout: 900000 });
  const tail = (res.stdout || '').trim().split('\n').slice(-3).join(' | ');
  if (res.status !== 0) {
    throw new Error(`${batch.file}: ${batch.script} exited ${res.status}. ${tail} ${(res.stderr || '').trim()}`);
  }
  return tail;
}

// The pool compares a miner answer against truth, so a row without it is not usable material.
function stampTruth(file) {
  const rows = readRows(file);
  let stamped = 0;
  for (const row of rows) {
    if (row.truth === undefined) {
      row.truth = row.chosen;
      stamped += 1;
    }
  }
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  return { rows: rows.length, stamped };
}

const normalize = (p) => String(p || '').trim().toLowerCase().replace(/\s+/g, ' ');
const wave1Prompts = new Map();
if (existsSync(WAVE1_DIR)) {
  for (const f of readdirSync(WAVE1_DIR).filter((f) => f.endsWith('.jsonl'))) {
    for (const row of readRows(path.join(WAVE1_DIR, f))) wave1Prompts.set(normalize(row.prompt), `${WAVE1_DIR}/${f}`);
  }
}

const summary = [];
const byIntent = {};
const problems = [];

for (const batch of BATCHES) {
  const out = path.join(OUT_DIR, batch.file);
  const tail = run(batch);
  const { rows, stamped } = stampTruth(out);
  const list = readRows(out);
  for (const row of list) {
    byIntent[row.intent] = (byIntent[row.intent] || 0) + 1;
    if (row.truth !== row.chosen) problems.push(`${batch.file}: truth differs from chosen for ${row.prompt.slice(0, 60)}`);
    if (wave1Prompts.has(normalize(row.prompt))) problems.push(`${batch.file}: prompt already in wave 1 (${wave1Prompts.get(normalize(row.prompt))})`);
    for (const field of ['source_kind', 'source_url', 'observed_at', 'response_sha256']) {
      if (!row.provenance?.[field]) problems.push(`${batch.file}: row without provenance.${field}`);
    }
  }
  summary.push({ file: batch.file, rows, stamped, note: batch.note, tail });
}

const total = summary.reduce((n, s) => n + s.rows, 0);
console.log(`\nwave 2 written to ${OUT_DIR}`);
for (const s of summary) console.log(`  ${s.file}: ${s.rows} rows (${s.stamped} stamped with truth) - ${s.note}`);
console.log(`total rows: ${total}`);
console.log(`by intent: ${JSON.stringify(byIntent, null, 0)}`);

if (problems.length) {
  console.error(`\n${problems.length} problems:`);
  for (const p of problems.slice(0, 10)) console.error(`  ${p}`);
  process.exitCode = 1;
} else {
  console.log('every row carries truth equal to its chosen side, real provenance, and a prompt wave 1 never used');
}
if (!total) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
